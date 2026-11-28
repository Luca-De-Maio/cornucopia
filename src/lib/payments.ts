// Pagos (P07). Hasta Mercado Pago (L1) el pago lo confirma un admin a mano, con el comprobante.
// Cada pago es una fila en `payments` con provider_payment_id UNIQUE: el mismo comprobante no sirve dos veces.
import { db } from "./db";
import { transition, type Actor } from "./orders";

export type PaymentResult = { ok: true } | { ok: false; error: string };

/** Normaliza el número de operación: sin espacios ni guiones, en mayúsculas. */
export const normalizeRef = (raw: string) => raw.replace(/[\s.-]/g, "").toUpperCase().slice(0, 60);

/**
 * Confirma un pago manual: valida el comprobante, registra el pago y pasa el pedido a «pagado», todo en una
 * transacción. transition() vuelve a validar rol (solo admin), monto exacto y vencimiento.
 */
export function confirmManualPayment(orderId: number, amount: number | undefined, reference: string, actor: Actor, now = new Date()): PaymentResult {
  const ref = normalizeRef(reference);
  if (ref.length < 4) return { ok: false, error: "Falta el número de operación del comprobante." };
  const conn = db();
  try {
    return conn.transaction((): PaymentResult => {
      const o = conn.prepare("SELECT payment_method FROM orders WHERE id = ?").get(orderId) as { payment_method: string } | undefined;
      if (!o) return { ok: false, error: "El pedido no existe." };
      const key = `${o.payment_method}:${ref}`;
      const used = conn.prepare("SELECT order_id FROM payments WHERE provider_payment_id = ?").get(key) as { order_id: number } | undefined;
      if (used) return { ok: false, error: used.order_id === orderId ? "Este pago ya está cargado." : "Ese comprobante ya se usó en otro pedido." };
      const t = transition(orderId, "pagado", actor, { amount, now, reason: `comprobante ${ref}` });
      if (!t.ok) throw new Rollback(t.error);
      conn
        .prepare("INSERT INTO payments (order_id, provider, provider_payment_id, amount, actor_kind, actor_id, created_at) VALUES (?,?,?,?,?,?,?)")
        .run(orderId, "manual", key, amount, actor.kind, actor.id, now.toISOString());
      return { ok: true };
    })();
  } catch (e) {
    if (e instanceof Rollback) return { ok: false, error: e.message };
    throw e;
  }
}

class Rollback extends Error {}

export function orderPayments(orderId: number) {
  return db().prepare("SELECT provider, provider_payment_id, amount, actor_id, created_at FROM payments WHERE order_id = ? ORDER BY id").all(orderId) as {
    provider: string; provider_payment_id: string; amount: number; actor_id: string; created_at: string;
  }[];
}
