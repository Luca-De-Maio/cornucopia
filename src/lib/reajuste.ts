// Reajuste cobrable (REA-01..06). La deuda por peso ya vive en `credits` (filas «ajuste de peso»); acá se emite una
// obligación de pago versionada por pedido para cobrarla aparte, sin tocar el pago original.
import type Database from "better-sqlite3";
import { db } from "./db";
import { enqueue } from "./notifier";
import { audit, type Actor } from "./orders";
import { normalizeRef } from "./payments";

const ADJ_REASONS = "('ajuste de peso','ajuste de peso (corrección)','pago de reajuste')";

export interface Charge {
  id: number;
  order_id: number;
  version: number;
  amount: number;
  status: "abierto" | "pagado" | "anulado" | "absorbido";
  created_at: string;
  created_by: string;
  settled_at: string | null;
  settled_by: string | null;
}

/** Lo que se puede cobrar hoy por el reajuste de este pedido: lo que debe el pedido, sin pasar la deuda total del cliente. */
export function payable(conn: Database.Database, orderId: number): number {
  const o = conn.prepare("SELECT customer_id FROM orders WHERE id = ?").get(orderId) as { customer_id: number } | undefined;
  if (!o) return 0;
  const orderDebt = -(conn.prepare(`SELECT COALESCE(SUM(amount),0) AS s FROM credits WHERE order_id = ? AND reason IN ${ADJ_REASONS}`).get(orderId) as { s: number }).s;
  const customerDebt = -(conn.prepare("SELECT COALESCE(SUM(amount),0) AS s FROM credits WHERE customer_id = ?").get(o.customer_id) as { s: number }).s;
  return Math.max(0, Math.min(orderDebt, customerDebt));
}

const openCharge = (conn: Database.Database, orderId: number) =>
  conn.prepare("SELECT * FROM adjustment_charges WHERE order_id = ? AND status = 'abierto'").get(orderId) as Charge | undefined;

/**
 * Deja la obligación al día con el libro: si cambió lo que se debe, anula la versión abierta y emite otra.
 * Se llama dentro de la transacción que movió el libro (pesos, corrección).
 */
export function syncCharge(conn: Database.Database, orderId: number, actor: Actor, now = new Date()): Charge | null {
  const due = payable(conn, orderId);
  const open = openCharge(conn, orderId);
  if (open && open.amount === due) return open;
  if (open) {
    conn.prepare("UPDATE adjustment_charges SET status = 'anulado', settled_at = ?, settled_by = ? WHERE id = ?").run(now.toISOString(), actor.id, open.id);
    audit(actor, "reajuste", open.id, "anulado", { amount: open.amount }, { motivo: "corrección de pesos", nuevo: due });
  }
  if (due <= 0) return null;
  const version = ((conn.prepare("SELECT COALESCE(MAX(version),0) AS v FROM adjustment_charges WHERE order_id = ?").get(orderId) as { v: number }).v) + 1;
  const r = conn
    .prepare("INSERT INTO adjustment_charges (order_id, version, amount, status, created_at, created_by) VALUES (?,?,?,'abierto',?,?)")
    .run(orderId, version, due, now.toISOString(), actor.id);
  const id = Number(r.lastInsertRowid);
  enqueue(conn, orderId, "reajuste", `rea:${id}`, { amount: due });
  return openCharge(conn, orderId) ?? null;
}

/** Al cobrar la deuda dentro de otro pedido: las obligaciones abiertas del cliente quedan absorbidas (REA-04). */
export function absorbCharges(conn: Database.Database, customerId: number, actor: Actor, now = new Date()): void {
  const rows = conn
    .prepare("SELECT k.id, k.amount FROM adjustment_charges k JOIN orders o ON o.id = k.order_id WHERE o.customer_id = ? AND k.status = 'abierto'")
    .all(customerId) as { id: number; amount: number }[];
  for (const r of rows) {
    conn.prepare("UPDATE adjustment_charges SET status = 'absorbido', settled_at = ?, settled_by = ? WHERE id = ?").run(now.toISOString(), actor.id, r.id);
    audit(actor, "reajuste", r.id, "absorbido", { amount: r.amount }, { motivo: "deuda cobrada en otro pedido" });
  }
}

export type PayResult = { ok: true } | { ok: false; error: string };

/** Registra el pago del reajuste (REA-03/05). Monto exacto, comprobante único, asiento compensatorio. */
export function payCharge(chargeId: number, amount: number | undefined, reference: string, actor: Actor, now = new Date()): PayResult {
  if (actor.kind !== "staff" || actor.role !== "admin") return { ok: false, error: "No tenés permiso para registrar pagos." };
  const ref = normalizeRef(reference);
  if (ref.length < 4) return { ok: false, error: "Falta el número de operación del comprobante." };
  const conn = db();
  return conn.transaction((): PayResult => {
    const c = conn.prepare("SELECT * FROM adjustment_charges WHERE id = ?").get(chargeId) as Charge | undefined;
    if (!c) return { ok: false, error: "El reajuste no existe." };
    if (c.status === "pagado") return { ok: false, error: "Este reajuste ya está pagado." };
    if (c.status === "anulado") return { ok: false, error: "Esa versión del reajuste se anuló por una corrección. Conciliá el pago a mano." };
    if (c.status === "absorbido") return { ok: false, error: "Esa deuda ya se cobró en otro pedido. Conciliá el pago a mano." };
    if (amount !== c.amount) return { ok: false, error: "El monto no coincide con el reajuste." };
    if (payable(conn, c.order_id) !== c.amount) return { ok: false, error: "El reajuste cambió. Reemitilo antes de cobrar." };
    const key = `reajuste:${ref}`;
    if (conn.prepare("SELECT 1 FROM payments WHERE provider_payment_id = ?").get(key)) return { ok: false, error: "Ese comprobante ya se usó." };
    const o = conn.prepare("SELECT customer_id FROM orders WHERE id = ?").get(c.order_id) as { customer_id: number };
    conn
      .prepare("INSERT INTO payments (order_id, provider, provider_payment_id, amount, actor_kind, actor_id, created_at) VALUES (?,'manual',?,?,?,?,?)")
      .run(c.order_id, key, c.amount, actor.kind, actor.id, now.toISOString());
    conn
      .prepare("INSERT INTO credits (customer_id, order_id, amount, reason, actor_kind, actor_id, op_key) VALUES (?,?,?,'pago de reajuste',?,?,?)")
      .run(o.customer_id, c.order_id, c.amount, actor.kind, actor.id, `rea-pay:${c.id}`);
    conn.prepare("UPDATE adjustment_charges SET status = 'pagado', settled_at = ?, settled_by = ? WHERE id = ?").run(now.toISOString(), actor.id, c.id);
    audit(actor, "reajuste", c.id, "pagado", { status: "abierto" }, { comprobante: ref, amount: c.amount });
    enqueue(conn, c.order_id, "reajuste_pagado", `rea-pay:${c.id}`, { amount: c.amount });
    return { ok: true };
  })();
}

export function orderCharges(orderId: number): Charge[] {
  return db().prepare("SELECT * FROM adjustment_charges WHERE order_id = ? ORDER BY version").all(orderId) as Charge[];
}

/** Reemitir a mano (por ejemplo, si una cancelación devolvió una deuda que había quedado absorbida). */
export function reissueCharge(orderId: number, actor: Actor): Charge | null {
  const conn = db();
  return conn.transaction(() => syncCharge(conn, orderId, actor))();
}
