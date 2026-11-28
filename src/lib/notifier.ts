// Avisos al cliente (P07, gancho de DIF-03 y DIF-09). Implementación «manual»: el aviso se guarda en `notifications`
// en la misma transacción que el evento, y una persona lo abre en WhatsApp desde el back office. Nada se envía solo.
import type Database from "better-sqlite3";
import type { Status } from "./config";
import { money } from "./format";

export type NoticeKind = Status | "credito" | "reajuste" | "reajuste_pagado" | "reclamo_rechazado" | "reposicion" | "reembolso";

const SITE = () => (process.env.SITE_URL ?? "").replace(/\/$/, "");

interface OrderForNotice {
  id: number;
  number: string;
  token: string;
  total: number;
  adjustment: number;
  phone: string;
  name: string;
  delivery_window: string;
}

function text(kind: NoticeKind, o: OrderForNotice, extra: { amount?: number; item?: string; reason?: string }): string | null {
  const link = SITE() ? `${SITE()}/pedido/${o.number}?t=${o.token}` : `pedido ${o.number}`;
  const first = o.name.split(" ")[0];
  switch (kind) {
    case "creado":
      return `Hola ${first}, recibimos tu pedido ${o.number} por ${money(o.total)}. Te pasamos los datos para pagar. Seguilo acá: ${link}`;
    case "pagado":
      return `¡Gracias ${first}! Recibimos el pago del pedido ${o.number}.`;
    case "armado":
      return o.adjustment
        ? `Tu pedido ${o.number} ya está armado. Por el peso real quedó ${o.adjustment < 0 ? `${money(-o.adjustment)} a tu favor para el próximo pedido` : `una diferencia de ${money(o.adjustment)}; te mandamos el detalle aparte`}.`
        : `Tu pedido ${o.number} ya está armado.`;
    case "en_reparto":
      return `Tu pedido ${o.number} va en camino, en la ventana de ${o.delivery_window}.`;
    case "entregado": {
      const survey = process.env.SURVEY_URL ? ` Si tenés un minuto, contanos qué tal: ${process.env.SURVEY_URL}` : "";
      return `Entregamos tu pedido ${o.number}. ¡Que lo disfrutes!${survey}`;
    }
    case "fallido":
      return `No pudimos entregar tu pedido ${o.number}${extra.reason ? ` (${extra.reason})` : ""}. Te escribimos para coordinar.`;
    case "cancelado":
      return `Tu pedido ${o.number} quedó cancelado.${extra.reason ? ` Motivo: ${extra.reason}.` : ""}`;
    case "reajuste":
      return `Hola ${first}: al pesar tu pedido ${o.number} salió un poco más (tope del 10 %). La diferencia es ${money(extra.amount ?? 0)}. Te pasamos los datos para transferir; si preferís, se suma al próximo pedido. Detalle: ${link}`;
    case "reajuste_pagado":
      return `¡Gracias! Recibimos los ${money(extra.amount ?? 0)} del reajuste del pedido ${o.number}. No debés nada.`;
    case "reclamo_rechazado":
      return `Hola ${first}, revisamos tu reclamo del pedido ${o.number}${extra.item ? ` (${extra.item})` : ""} y no corresponde la devolución${extra.reason ? `: ${extra.reason}` : ""}. Si querés, lo charlamos por acá.`;
    case "reposicion":
      return `Hola ${first}, te reponemos ${extra.item ?? "el producto"} sin cargo en el próximo reparto (pedido ${extra.reason ?? ""}).`;
    case "reembolso":
      return `Hola ${first}, te transferimos ${money(extra.amount ?? 0)}${extra.item ? ` por ${extra.item}` : ""} del pedido ${o.number}.`;
    case "credito":
      return `Te acreditamos ${money(extra.amount ?? 0)}${extra.item ? ` por ${extra.item}` : ""} como saldo a favor para el próximo pedido.`;
    default:
      return null;
  }
}

/**
 * Deja el aviso listo para mandar. `eventKey` es único: si la misma operación se reintenta, no se duplica.
 * Se llama dentro de la transacción del evento.
 */
export function enqueue(conn: Database.Database, orderId: number, kind: NoticeKind, eventKey: string, extra: { amount?: number; item?: string; reason?: string } = {}) {
  const o = conn
    .prepare(
      `SELECT o.id, o.number, o.token, o.total, o.adjustment, o.delivery_window, c.phone, COALESCE(o.contact_name, c.name) AS name
       FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = ?`,
    )
    .get(orderId) as OrderForNotice | undefined;
  if (!o) return;
  const body = text(kind, o, extra);
  if (!body) return;
  conn
    .prepare("INSERT INTO notifications (order_id, kind, event_key, channel, to_phone, body) VALUES (?,?,?,'manual',?,?) ON CONFLICT(event_key) DO NOTHING")
    .run(orderId, kind, eventKey, o.phone, body);
}

/** Teléfono para wa.me: 10 dígitos argentinos → 549 + número. */
export function waPhone(phone: string): string {
  const d = phone.replace(/\D/g, "");
  if (d.startsWith("54")) return d;
  return d.length === 10 ? `549${d}` : d;
}

export const waLink = (phone: string, body: string) => `https://wa.me/${waPhone(phone)}?text=${encodeURIComponent(body)}`;
