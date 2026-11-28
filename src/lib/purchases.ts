// Compra del día (FO §4.1 «Compra»): sugerencia en bultos → lo que el admin acepta → lo que se recibió y a cuánto.
// Lo que no alcanza pasa a faltantes; lo que sobra queda como sobrante o descarte. Mediciones de volumen: FO §7.1.
import { db } from "./db";
import { purchaseList } from "./data";
import type { Actor } from "./orders";

export type Res = { ok: true } | { ok: false; error: string };
const isAdmin = (a: Actor) => a.kind === "staff" && a.role === "admin";
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export interface PurchaseRow {
  product_id: number;
  name: string;
  unit: string;
  supplier: string;
  ordered_qty: number;
  suggested_bultos: number;
  accepted_bultos: number | null;
  bulto_qty: number;
  bulto_label: string;
  received_qty: number | null;
  cost_total: number | null;
  discard_qty: number | null;
  /** Recibido − descarte − pedido. Negativo = faltante para el armado. */
  balance: number | null;
}

/** Lista del día: lo sugerido por la suma de pedidos confirmados, con lo aceptado y lo recibido si existe. */
export function dayPurchases(date: string): PurchaseRow[] {
  const saved = new Map(
    (db().prepare("SELECT * FROM purchases WHERE delivery_date = ?").all(date) as {
      product_id: number; accepted_bultos: number; received_qty: number | null; cost_total: number | null; discard_qty: number | null; bulto_qty: number;
    }[]).map((p) => [p.product_id, p]),
  );
  return purchaseList(date).map((r) => {
    const p = saved.get(r.productId);
    const rec = p?.received_qty ?? null;
    return {
      product_id: r.productId, name: r.name, unit: r.unit, supplier: r.supplier, ordered_qty: r.ordered, suggested_bultos: r.bultos,
      accepted_bultos: p?.accepted_bultos ?? null, bulto_qty: r.bultoQty, bulto_label: r.bultoLabel, received_qty: rec, cost_total: p?.cost_total ?? null,
      discard_qty: p?.discard_qty ?? null, balance: rec === null ? null : r3(rec - (p?.discard_qty ?? 0) - r.ordered),
    };
  });
}

/**
 * Aceptar la compra de un puesto: guarda lo sugerido y lo aceptado (SUG-02), aunque sean iguales.
 * Solo productos que están en la lista del día; volver a aceptar actualiza mientras no se haya recibido.
 */
export function acceptPurchase(date: string, bultos: Record<number, number>, actor: Actor, now = new Date()): Res {
  if (!isAdmin(actor)) return { ok: false, error: "Solo el admin acepta la compra." };
  const list = new Map(purchaseList(date).map((r) => [r.productId, r]));
  const conn = db();
  try {
    return conn.transaction((): Res => {
      for (const [k, v] of Object.entries(bultos)) {
        const r = list.get(Number(k));
        if (!r) throw new Error("Ese producto no está en la compra de este día.");
        if (!Number.isInteger(v) || v < 0 || v > 200) throw new Error(`Bultos inválidos para ${r.name}.`);
        const prev = conn.prepare("SELECT received_qty FROM purchases WHERE delivery_date = ? AND product_id = ?").get(date, r.productId) as { received_qty: number | null } | undefined;
        if (prev && prev.received_qty !== null) throw new Error(`${r.name} ya se recibió: no se cambia lo aceptado.`);
        conn
          .prepare(
            `INSERT INTO purchases (delivery_date, product_id, supplier, ordered_qty, suggested_bultos, accepted_bultos, bulto_qty, accepted_by, accepted_at)
             VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT (delivery_date, product_id) DO UPDATE SET ordered_qty = excluded.ordered_qty,
             suggested_bultos = excluded.suggested_bultos, accepted_bultos = excluded.accepted_bultos, accepted_by = excluded.accepted_by, accepted_at = excluded.accepted_at`,
          )
          .run(date, r.productId, r.supplier, r.ordered, r.bultos, v, r.bultoQty, actor.id, now.toISOString());
        conn
          .prepare("INSERT INTO suggestions (kind, entity, entity_id, suggested_json, accepted_json, accepted_by, accepted_at, model) VALUES ('compra','purchase',?,?,?,?,?,'bultos-v0')")
          .run(`${date}:${r.productId}`, JSON.stringify({ bultos: r.bultos, pedido: r.ordered }), JSON.stringify({ bultos: v }), actor.id, now.toISOString());
      }
      return { ok: true };
    })();
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Cargar lo recibido: cantidad real, costo total pagado y descarte. Lo imposible se rechaza. */
export function receivePurchase(
  date: string,
  productId: number,
  input: { receivedQty: number; costTotal: number; discardQty: number },
  actor: Actor,
  now = new Date(),
): Res {
  if (!isAdmin(actor)) return { ok: false, error: "Solo el admin carga la compra." };
  const { receivedQty: q, costTotal: c, discardQty: d } = input;
  if (![q, c, d].every(Number.isFinite) || q < 0 || c < 0 || d < 0) return { ok: false, error: "Cantidades o costo inválidos." };
  if (d > q) return { ok: false, error: "El descarte no puede ser mayor que lo recibido." };
  if (!Number.isInteger(c)) return { ok: false, error: "El costo va en pesos enteros." };
  const p = db().prepare("SELECT accepted_bultos, bulto_qty FROM purchases WHERE delivery_date = ? AND product_id = ?").get(date, productId) as
    | { accepted_bultos: number; bulto_qty: number }
    | undefined;
  if (!p) return { ok: false, error: "Primero aceptá la compra de ese producto." };
  // Más del doble de lo aceptado es casi seguro un error de tipeo (kg por unidades, o un cero de más).
  if (q > Math.max(p.accepted_bultos, 1) * p.bulto_qty * 2) return { ok: false, error: "Lo recibido es más del doble de lo aceptado: revisá la unidad." };
  db()
    .prepare("UPDATE purchases SET received_qty = ?, cost_total = ?, discard_qty = ?, received_by = ?, received_at = ? WHERE delivery_date = ? AND product_id = ?")
    .run(r3(q), c, r3(d), actor.id, now.toISOString(), date, productId);
  return { ok: true };
}

/** Lo que no alcanza para armar: el armado lo resuelve como faltante (reintegro o reemplazo, P12). */
export function shortages(date: string) {
  return dayPurchases(date).filter((r) => r.balance !== null && r.balance < 0).map((r) => ({ product_id: r.product_id, name: r.name, unit: r.unit, missing: -r.balance! }));
}

/**
 * Medición de volumen de un producto (FO §7.1): balde graduado, kg y litros. Crea una versión nueva y actualiza el
 * producto; las sugerencias ya hechas guardan la versión que usaron y no cambian.
 */
export function recordMeasurement(productId: number, m: { kg: number; liters: number }, actor: Actor): { ok: true; version: number } | { ok: false; error: string } {
  if (!isAdmin(actor)) return { ok: false, error: "Solo el admin carga mediciones." };
  if (!(m.kg > 0 && m.kg <= 30 && m.liters > 0 && m.liters <= 30)) return { ok: false, error: "Medición inválida (kg y litros entre 0 y 30)." };
  const lpk = Math.round((m.liters / m.kg) * 100) / 100;
  if (lpk < 0.5 || lpk > 25) return { ok: false, error: "Litros por kg fuera de rango: revisá la medición." };
  const conn = db();
  return conn.transaction(() => {
    const p = conn.prepare("SELECT shape_version FROM products WHERE id = ?").get(productId) as { shape_version: number } | undefined;
    if (!p) return { ok: false as const, error: "El producto no existe." };
    const version = p.shape_version + 1;
    conn
      .prepare("INSERT INTO product_measurements (product_id, version, kg, liters, liters_per_kg, measured_by) VALUES (?,?,?,?,?,?)")
      .run(productId, version, m.kg, m.liters, lpk, actor.id);
    conn.prepare("UPDATE products SET liters_per_kg = ?, shape_version = ? WHERE id = ?").run(lpk, version, productId);
    return { ok: true as const, version };
  })();
}

/** Cuántos productos ya tienen medición propia (meta del protocolo: 25). */
export function measuredCount(): number {
  return (db().prepare("SELECT COUNT(DISTINCT product_id) AS n FROM product_measurements").get() as { n: number }).n;
}
