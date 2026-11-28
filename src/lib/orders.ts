// Máquina de estados del pedido (FO §1). Única puerta para cambiar orders.status: transition().
// La base lo refuerza: un UPDATE de status sin su evento falla (trigger orders_status_guard en db.ts).
import type Database from "better-sqlite3";
import type { Status } from "./config";
import { db } from "./db";
import { deliveryDates } from "./logic";
import { enqueue } from "./notifier";
import type { Role } from "./staff";

export type ActorKind = "cliente" | "staff" | "sistema" | "webhook";
/** Quién hace la acción. El id nunca viene de un formulario: lo pone el servidor (sesión, token o sistema). */
export interface Actor {
  kind: ActorKind;
  id: string;
  /** Rol del usuario del back office (solo para kind "staff"). */
  role?: Role;
}
/** Actor admin genérico para tests y scripts. En la app el actor sale de la sesión (staffActor). */
export const SHARED_ADMIN: Actor = { kind: "staff", id: "admin-compartido", role: "admin" };
export const SYSTEM: Actor = { kind: "sistema", id: "sistema" };

/** carga/entrega: para el repartidor, exige los scans (FO §4.3). El admin puede hacerlo a mano y queda auditado. */
type Check = "monto" | "antes_del_cierre" | "motivo" | "carga" | "entrega";
interface Edge {
  from: Status;
  to: Status;
  actors: ActorKind[];
  /** Si el actor es staff, qué roles pueden. Sin esta lista: solo admin. */
  roles?: Role[];
  checks?: Check[];
  /** Transición provisoria del back office actual. La saca el paso indicado cuando exista el flujo real. */
  interino?: "P16";
  /** Qué movimiento de saldo genera. */
  money?: "revertir_saldo" | "revertir_saldo_y_reintegrar";
  label: string;
}

/** Tabla de FO §1. Lo que no está acá no se puede hacer. */
export const EDGES: readonly Edge[] = [
  { from: "creado", to: "pagado", actors: ["webhook", "staff"], checks: ["monto"], label: "Confirmar pago" },
  { from: "creado", to: "cancelado", actors: ["sistema", "staff"], checks: ["motivo"], money: "revertir_saldo", label: "Cancelar (sin pago)" },
  { from: "pagado", to: "cancelado", actors: ["cliente", "staff", "sistema"], checks: ["antes_del_cierre", "motivo"], money: "revertir_saldo_y_reintegrar", label: "Cancelar y reintegrar" },
  { from: "pagado", to: "confirmado", actors: ["sistema"], label: "Cierre del día" },
  { from: "confirmado", to: "en_armado", actors: ["staff"], roles: ["admin", "armador"], label: "Empezar armado" },
  { from: "en_armado", to: "armado", actors: ["sistema"], label: "Bolsas cerradas" },
  { from: "armado", to: "en_reparto", actors: ["staff"], roles: ["admin", "repartidor"], checks: ["carga"], label: "Cargado en el auto" },
  { from: "en_reparto", to: "entregado", actors: ["staff"], roles: ["admin", "repartidor"], checks: ["entrega"], label: "Entregado" },
  { from: "en_reparto", to: "fallido", actors: ["staff"], roles: ["admin", "repartidor"], checks: ["motivo"], label: "Falló la entrega" },
  { from: "fallido", to: "reprogramado", actors: ["staff"], checks: ["motivo"], label: "Reprogramar" },
  { from: "fallido", to: "cancelado", actors: ["staff"], checks: ["motivo"], money: "revertir_saldo_y_reintegrar", label: "Cancelar y reintegrar" },
];

/** Transiciones que un actor puede intentar desde un estado (para mostrar botones; el servidor vuelve a validar). */
export function nextFor(status: Status, kind: ActorKind, role?: Role): Edge[] {
  return EDGES.filter((e) => e.from === status && allows(e, { kind, id: "", role }));
}

function allows(e: Edge, actor: Actor): boolean {
  if (!e.actors.includes(actor.kind)) return false;
  if (actor.kind !== "staff") return true;
  return !!actor.role && (e.roles ?? ["admin"]).includes(actor.role);
}

export interface TransitionOpts {
  reason?: string;
  /** Para confirmar un pago: monto recibido, tiene que ser igual al total del pedido. */
  amount?: number;
  now?: Date;
}
export type TransitionResult = { ok: true; from: Status; to: Status } | { ok: false; error: string };

/** Cambia el estado de un pedido validando la tabla, el actor y las condiciones. Todo en una transacción. */
export function transition(orderId: number, to: Status, actor: Actor, opts: TransitionOpts = {}): TransitionResult {
  const conn = db();
  return conn.transaction((): TransitionResult => {
    const o = conn.prepare("SELECT id, number, status, total, customer_id, delivery_date, expires_at, parent_id FROM orders WHERE id = ?").get(orderId) as
      | { id: number; number: string; status: Status; total: number; customer_id: number; delivery_date: string; expires_at: string | null; parent_id: number | null }
      | undefined;
    if (!o) return { ok: false, error: "El pedido no existe." };
    // Se revalida en cada operación, aunque el job programado no haya corrido.
    if (o.status === "creado" && to !== "cancelado" && o.expires_at && o.expires_at <= (opts.now ?? new Date()).toISOString())
      return { ok: false, error: "El pedido venció sin pago." };
    const candidates = EDGES.filter((e) => e.from === o.status && e.to === to);
    if (!candidates.length) return { ok: false, error: `No se puede pasar de «${o.status}» a «${to}».` };
    const edge = candidates.find((e) => allows(e, actor));
    if (!edge) return { ok: false, error: "No tenés permiso para este cambio." };
    const reason = (opts.reason ?? "").trim().slice(0, 300);
    // Familia (AGR-05): el agregado viaja con el padre. El padre no sale si un agregado pago no está armado,
    // y un agregado no sale ni se entrega por su cuenta.
    const kids = o.parent_id ? [] : (conn.prepare("SELECT id, status FROM orders WHERE parent_id = ? AND status != 'cancelado'").all(o.id) as { id: number; status: Status }[]);
    if (o.parent_id && ["en_reparto", "entregado", "fallido"].includes(to) && actor.id.indexOf("familia:") !== 0)
      return { ok: false, error: "El agregado sale y se entrega junto con su pedido original." };
    if (to === "en_reparto" && kids.some((k) => ["pagado", "confirmado", "en_armado"].includes(k.status)))
      return { ok: false, error: "Falta armar un agregado de este pedido." };
    for (const c of edge.checks ?? []) {
      if (c === "motivo" && reason.length < 3) return { ok: false, error: "Falta el motivo." };
      if (c === "monto" && opts.amount !== o.total) return { ok: false, error: "El monto no coincide con el total del pedido." };
      if ((c === "carga" || c === "entrega") && actor.role === "repartidor" && !o.parent_id) {
        const scans = conn
          .prepare(
            `SELECT COUNT(*) AS bags, SUM(EXISTS (SELECT 1 FROM bag_scans s WHERE s.bag_id = b.id AND s.kind = ?)) AS done FROM bags b WHERE b.order_id = ?`,
          )
          .get(c, o.id) as { bags: number; done: number | null };
        if (!scans.bags) return { ok: false, error: "El pedido no tiene bolsas." };
        if (c === "carga" && (scans.done ?? 0) < scans.bags) return { ok: false, error: `Faltan cargar ${scans.bags - (scans.done ?? 0)} bolsa(s).` };
        if (c === "entrega" && !scans.done) return { ok: false, error: "Escaneá una bolsa del pedido en la puerta." };
      }
      if (c === "antes_del_cierre" && !deliveryDates(opts.now ?? new Date()).includes(o.delivery_date))
        return { ok: false, error: "Ya pasó el cierre de pedidos: no se puede cancelar." };
    }
    const ev = conn
      .prepare("INSERT INTO order_events (order_id, from_status, to_status, actor_kind, actor_id, reason) VALUES (?,?,?,?,?,?)")
      .run(orderId, o.status, to, actor.kind, actor.id, reason || (opts.amount !== undefined ? `monto ${opts.amount}` : ""));
    const stamp = to === "entregado" ? ", delivered_at = datetime('now')" : to === "armado" ? ", packed_at = datetime('now')" : "";
    conn.prepare(`UPDATE orders SET status = ?${stamp} WHERE id = ?`).run(to, orderId);
    if (edge.money) bookCancellation(conn, o, edge.money === "revertir_saldo_y_reintegrar", actor);
    // Aviso al cliente en la misma transacción. «Confirmado» es interno: no se avisa.
    // Una cancelación por vencimiento de un pedido que nunca se pagó tampoco: el cliente no hizo nada mal.
    const silent = to === "confirmado" || (to === "cancelado" && o.status === "creado" && actor.kind === "sistema");
    if (!silent) enqueue(conn, orderId, to, `event:${ev.lastInsertRowid}`, { reason: edge.checks?.includes("motivo") && actor.kind === "staff" ? reason : undefined });
    // Lo que le pasa al padre en la calle (o su cancelación) le pasa a sus agregados vigentes.
    if (kids.length && ["en_reparto", "entregado", "fallido", "cancelado"].includes(to)) {
      const along: Actor = { ...actor, id: `familia:${o.number}:${actor.id}` };
      for (const k of kids) {
        const follows = k.status === o.status || (to === "cancelado" && ["creado", "pagado"].includes(k.status));
        if (!follows) continue;
        // Un agregado impago o pagado se cancela como sistema; uno que viajó con el padre, con el mismo actor.
        const who: Actor = to === "cancelado" && k.status !== o.status ? { kind: "sistema", id: `familia:${o.number}` } : along;
        const r = transition(k.id, to, who, { ...opts, reason: reason || `con el pedido ${o.number}` });
        if (!r.ok) throw new Error(`Agregado: ${r.error}`);
      }
    }
    return { ok: true, from: o.status, to };
  })();
}

/**
 * Al cancelar: devuelve el saldo que el pedido usó (o la deuda que cobró) y, si estaba pagado, reintegra el total
 * a saldo. Cada movimiento tiene op_key única: repetir la cancelación no duplica plata.
 */
function bookCancellation(
  conn: Database.Database,
  o: { id: number; total: number; customer_id: number },
  refundPaid: boolean,
  actor: Actor,
) {
  const used = (
    conn
      .prepare("SELECT COALESCE(SUM(amount),0) AS s FROM credits WHERE order_id = ? AND reason IN ('saldo usado','deuda cobrada')")
      .get(o.id) as { s: number }
  ).s;
  const ins = conn.prepare(
    "INSERT INTO credits (customer_id, order_id, amount, reason, actor_kind, actor_id, op_key) VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
  );
  if (used !== 0) ins.run(o.customer_id, o.id, -used, "reversión por cancelación", actor.kind, actor.id, `cancel-reversal:${o.id}`);
  if (refundPaid && o.total > 0) ins.run(o.customer_id, o.id, o.total, "reintegro por cancelación", actor.kind, actor.id, `cancel-refund:${o.id}`);
}

export interface OrderEvent {
  id: number;
  from_status: Status | null;
  to_status: Status;
  actor_kind: string;
  actor_id: string;
  reason: string;
  created_at: string;
}
export function orderEvents(orderId: number): OrderEvent[] {
  return db().prepare("SELECT * FROM order_events WHERE order_id = ? ORDER BY id").all(orderId) as OrderEvent[];
}

/** Registro de auditoría para cambios que no son de estado (pesos, precios, verificación). */
export function audit(actor: Actor, entity: string, entityId: string | number, action: string, before: unknown, after: unknown) {
  db()
    .prepare("INSERT INTO audit_log (actor_kind, actor_id, entity, entity_id, action, before_json, after_json) VALUES (?,?,?,?,?,?,?)")
    .run(actor.kind, actor.id, entity, String(entityId), action, JSON.stringify(before ?? null), JSON.stringify(after ?? null));
}
