// Reclamos (DEV-01). En P06 solo existe el tipo «arrepentimiento»; calidad, faltantes y resoluciones llegan en P17.
import crypto from "node:crypto";
import { db } from "./db";
import { DAY_CAPACITY } from "./config";
import { getOrderPublic, hashIp, normalizePhone } from "./data";
import { deliveryDates } from "./logic";
import { transition, type Actor } from "./orders";
import { enqueue } from "./notifier";
import { PHOTOS_ENABLED } from "./packing";

export const CLAIM_KINDS = ["arrepentimiento", "calidad", "faltante", "equivocado", "otro"] as const;
export const MAX_WITHDRAWALS_PER_IP_HOUR = 5;
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // sin 0/O ni 1/I

function newCode(): string {
  const bytes = crypto.randomBytes(8);
  return `AR-${[...bytes].map((b) => ALPHABET[b % 32]).join("")}`;
}

export type WithdrawalResult = { ok: true; code: string } | { ok: false; error: string };

/**
 * Botón de arrepentimiento: cualquiera puede pedirlo con número de pedido y teléfono, sin login.
 * La respuesta es la misma exista o no el pedido (no confirma datos de nadie), y no cancela nada:
 * genera un trámite que revisa un admin. Si número y teléfono coinciden, el reclamo queda enlazado al pedido.
 */
export function requestWithdrawal(
  input: { number: string; phone: string; reason: string; ip?: string },
  now = new Date(),
): WithdrawalResult {
  const number = input.number.trim().toUpperCase();
  const phone = normalizePhone(input.phone);
  if (!/^V-\d{4,6}(-A\d)?$/.test(number)) return { ok: false, error: "El número de pedido es como V-0142." };
  if (phone.length < 8 || phone.length > 15) return { ok: false, error: "El teléfono no es válido." };
  const reason = input.reason.trim().slice(0, 500);
  const ipHash = input.ip ? hashIp(input.ip) : null;
  const conn = db();
  return conn.transaction((): WithdrawalResult => {
    if (ipHash) {
      const n = (conn
        .prepare("SELECT COUNT(*) AS n FROM claims WHERE ip_hash = ? AND created_at > ?")
        .get(ipHash, new Date(now.getTime() - 3_600_000).toISOString()) as { n: number }).n;
      if (n >= MAX_WITHDRAWALS_PER_IP_HOUR) return { ok: false, error: "Recibimos muchas solicitudes desde esta conexión. Probá en un rato o escribinos." };
    }
    const match = conn
      .prepare("SELECT o.id FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.number = ? AND c.phone = ?")
      .get(number, phone) as { id: number } | undefined;
    let code = newCode();
    while (conn.prepare("SELECT 1 FROM claims WHERE code = ?").get(code)) code = newCode();
    conn
      .prepare(
        `INSERT INTO claims (code, order_id, kind, reason, submitted_number, submitted_phone, ip_hash, created_by, created_at)
         VALUES (?,?,'arrepentimiento',?,?,?,?,'cliente:formulario',?)`,
      )
      .run(code, match?.id ?? null, reason, number, phone, ipHash, now.toISOString());
    return { ok: true, code };
  })();
}

export interface ClaimRow {
  id: number;
  code: string;
  order_id: number | null;
  order_number: string | null;
  kind: string;
  reason: string;
  status: string;
  submitted_number: string;
  submitted_phone: string;
  created_at: string;
  amount: number | null;
  qty: number | null;
  customer_id: number | null;
  resolution_note: string | null;
  resolution: string | null;
  auto: number;
  product: string | null;
  replacement_number: string | null;
}

export function listClaims(): ClaimRow[] {
  return db()
    .prepare(
      `SELECT k.id, k.code, k.order_id, o.number AS order_number, k.kind, k.reason, k.status, k.submitted_number, k.submitted_phone, k.created_at,
         k.amount, k.qty, k.resolution, k.auto, k.customer_id, k.resolution_note, i.name AS product, r.number AS replacement_number
       FROM claims k LEFT JOIN orders o ON o.id = k.order_id LEFT JOIN order_items i ON i.id = k.item_id LEFT JOIN orders r ON r.id = k.replacement_order_id ORDER BY k.status = 'abierto' DESC, k.id DESC LIMIT 200`,
    )
    .all() as ClaimRow[];
}

// ───────────────────────── P17: reclamos de calidad, faltante o producto equivocado ─────────────────────────

/** Ventana para reclamar desde la entrega (DEV-03). */
export const CLAIM_WINDOW_HOURS = 24;
/** Aprobación automática (DEV-05, decisión d07 abierta): tope por reclamo y reclamos previos en 30 días [supuestos]. */
export const claimAutoMax = () => Number(process.env.CLAIM_AUTO_MAX ?? 8000);
export const claimAutoPerMonth = () => Number(process.env.CLAIM_AUTO_PER_30D ?? 2);
const CUSTOMER_KINDS = ["calidad", "faltante", "equivocado"] as const;
type CustomerKind = (typeof CUSTOMER_KINDS)[number];

/**
 * Lo cobrado por un ítem (DEV-02): precio × lo que se entregó. Lo que se reintegró como faltante en el armado no
 * cuenta (ya volvió); el peso real reemplaza al pedido. Menos lo ya reclamado (abierto o aprobado).
 */
export function claimable(itemId: number): { charged: number; claimed: number; remaining: number; deliveredQty: number } {
  const conn = db();
  const it = conn.prepare("SELECT price, qty, unit, real_kg FROM order_items WHERE id = ?").get(itemId) as { price: number; qty: number; unit: string; real_kg: number | null } | undefined;
  if (!it) return { charged: 0, claimed: 0, remaining: 0, deliveredQty: 0 };
  const parts = conn.prepare("SELECT qty, state, real_kg FROM bag_items WHERE item_id = ?").all(itemId) as { qty: number; state: string; real_kg: number | null }[];
  const delivered = parts.length
    ? parts.reduce((s, p) => s + (p.state === "falta" ? 0 : p.state === "listo" && p.real_kg !== null ? p.real_kg : p.qty), 0)
    : it.unit === "kg" && it.real_kg !== null ? it.real_kg : it.qty;
  const deliveredQty = Math.round(delivered * 1000) / 1000;
  const charged = Math.round(it.price * deliveredQty);
  const claimed = (conn.prepare("SELECT COALESCE(SUM(amount),0) AS s FROM claims WHERE item_id = ? AND status IN ('abierto','aprobado','resuelto')").get(itemId) as { s: number }).s;
  return { charged, claimed, remaining: Math.max(0, charged - claimed), deliveredQty };
}

export type ClaimResult = { ok: true; code: string; status: "abierto" | "aprobado"; amount: number } | { ok: false; error: string };

/**
 * Reclamo del cliente desde el link del pedido (número + token). El monto lo calcula el servidor. Si entra en el tope
 * y el cliente tiene pocos reclamos, se aprueba solo y acredita saldo en la misma transacción (DEV-05/06).
 */
export function fileClaim(
  number: string,
  token: string,
  input: { itemId: number; kind: string; qty: number; reason: string; photoKey?: string },
  now = new Date(),
): ClaimResult {
  const found = getOrderPublic(number, token, now);
  if (!found) return { ok: false, error: "No encontramos ese pedido." };
  const o = found.order;
  if (o.status !== "entregado" || !o.delivered_at) return { ok: false, error: "Se puede reclamar cuando el pedido está entregado." };
  const deliveredAt = new Date(`${o.delivered_at.replace(" ", "T")}Z`).getTime();
  if (now.getTime() - deliveredAt > CLAIM_WINDOW_HOURS * 3_600_000) return { ok: false, error: `Pasaron más de ${CLAIM_WINDOW_HOURS} h desde la entrega: escribinos por WhatsApp.` };
  if (!(CUSTOMER_KINDS as readonly string[]).includes(input.kind)) return { ok: false, error: "Elegí qué pasó." };
  const item = found.items.find((i) => i.id === input.itemId);
  if (!item) return { ok: false, error: "Ese producto no es de este pedido." };
  const reason = input.reason.trim().slice(0, 500);
  if (reason.length < 5) return { ok: false, error: "Contanos qué pasó (al menos unas palabras)." };
  if (PHOTOS_ENABLED() && !input.photoKey) return { ok: false, error: "Subí una foto del producto." };
  const conn = db();
  return conn.transaction((): ClaimResult => {
    const c = claimable(item.id);
    if (!Number.isFinite(input.qty) || input.qty <= 0 || input.qty > c.deliveredQty + 1e-9) return { ok: false, error: "La cantidad no puede ser mayor que la entregada." };
    if (c.remaining <= 0) return { ok: false, error: "Ese producto ya está reclamado por completo." };
    const amount = Math.min(Math.round(item.price * input.qty), c.remaining);
    const since = sqlTime(new Date(now.getTime() - 30 * 86_400_000));
    const recent = (conn
      .prepare("SELECT COUNT(*) AS n FROM claims WHERE customer_id = ? AND kind != 'arrepentimiento' AND status != 'rechazado' AND created_at > ?")
      .get(o.customer_id, since) as { n: number }).n;
    const auto = amount <= claimAutoMax() && recent < claimAutoPerMonth();
    const code = newCode().replace("AR-", "RC-");
    const r = conn
      .prepare(
        `INSERT INTO claims (code, order_id, item_id, customer_id, kind, qty, reason, photo_key, status, resolution, amount, created_by, created_at, resolved_by, resolved_at, auto)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(code, o.id, item.id, o.customer_id, input.kind as CustomerKind, input.qty, reason, input.photoKey ?? null, auto ? "aprobado" : "abierto", auto ? "saldo" : null,
        amount, `cliente:${o.customer_id}`, sqlTime(now), auto ? "sistema:auto" : null, auto ? sqlTime(now) : null, auto ? 1 : 0);
    if (auto) credit(Number(r.lastInsertRowid), o.customer_id, o.id, amount, item.name, "sistema", "auto");
    return { ok: true, code, status: auto ? "aprobado" : "abierto", amount };
  })();
}

function credit(claimId: number, customerId: number, orderId: number, amount: number, product: string, kind: string, actorId: string) {
  const conn = db();
  conn
    .prepare("INSERT INTO credits (customer_id, order_id, amount, reason, actor_kind, actor_id, op_key) VALUES (?,?,?,?,?,?,?)")
    .run(customerId, orderId, amount, `reclamo: ${product}`, kind, actorId, `claim:${claimId}`);
  // DEV-10: «Te acreditamos $X por {producto}», listo para mandar a mano (misma transacción).
  enqueue(conn, orderId, "credito", `claim:${claimId}`, { amount, item: product });
}

const sqlTime = (d: Date) => d.toISOString().replace("T", " ").slice(0, 19);

export type Resolution =
  | { decision: "rechazar"; note: string }
  | { decision: "aprobar"; resolution: "saldo" | "reposicion"; note?: string };

/** El admin resuelve un reclamo abierto (DEV-06). Todo en una transacción: si algo falla, no queda nada a medias. */
export function resolveClaim(claimId: number, r: Resolution, actor: Actor, now = new Date()): { ok: true; replacement?: string } | { ok: false; error: string } {
  if (!(actor.kind === "staff" && actor.role === "admin")) return { ok: false, error: "Solo el admin resuelve reclamos." };
  const conn = db();
  try {
    return conn.transaction(() => {
      const c = conn.prepare("SELECT c.*, i.name AS product, i.product_id, i.unit, i.storage FROM claims c LEFT JOIN order_items i ON i.id = c.item_id WHERE c.id = ?").get(claimId) as
        | { id: number; status: string; kind: string; order_id: number; customer_id: number; amount: number; qty: number; product: string; product_id: number; unit: string; storage: string }
        | undefined;
      if (!c) return { ok: false as const, error: "El reclamo no existe." };
      if (c.kind === "arrepentimiento") return { ok: false as const, error: "El arrepentimiento se gestiona aparte." };
      if (c.status !== "abierto") return { ok: false as const, error: "Ese reclamo ya está resuelto." };
      const note = (r.note ?? "").trim().slice(0, 300);
      if (r.decision === "rechazar") {
        if (note.length < 5) return { ok: false as const, error: "Falta el motivo del rechazo." };
        conn.prepare("UPDATE claims SET status = 'rechazado', resolution_note = ?, resolved_by = ?, resolved_at = ? WHERE id = ? AND status = 'abierto'").run(note, actor.id, sqlTime(now), claimId);
        enqueue(conn, c.order_id, "reclamo_rechazado", `claim:${claimId}`, { item: c.product, reason: note });
        return { ok: true as const };
      }
      if (r.resolution === "saldo") {
        credit(claimId, c.customer_id, c.order_id, c.amount, c.product, actor.kind, actor.id);
        conn.prepare("UPDATE claims SET status = 'aprobado', resolution = 'saldo', resolution_note = ?, resolved_by = ?, resolved_at = ? WHERE id = ?").run(note, actor.id, sqlTime(now), claimId);
        return { ok: true as const };
      }
      const number = createReplacement(c, actor, now);
      conn.prepare("UPDATE claims SET status = 'aprobado', resolution = 'reposicion', resolution_note = ?, resolved_by = ?, resolved_at = ?, replacement_order_id = (SELECT id FROM orders WHERE number = ?) WHERE id = ?")
        .run(note, actor.id, sqlTime(now), number, claimId);
      enqueue(conn, c.order_id, "reposicion", `claim:${claimId}`, { item: c.product, reason: number });
      return { ok: true as const, replacement: number };
    })();
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Reposición: pedido de $0 con el producto reclamado, para la próxima fecha con cupo, ya pagado (DEV-06). */
function createReplacement(c: { id: number; order_id: number; product_id: number; product: string; unit: string; storage: string; qty: number }, actor: Actor, now: Date): string {
  const conn = db();
  const exists = conn.prepare("SELECT number FROM orders WHERE replacement_claim_id = ?").get(c.id) as { number: string } | undefined;
  if (exists) return exists.number;
  const date = deliveryDates(now, 4).find((d) => (conn.prepare("SELECT COUNT(*) AS n FROM orders WHERE delivery_date = ? AND status != 'cancelado'").get(d) as { n: number }).n < DAY_CAPACITY);
  if (!date) throw new Error("No hay cupo en los próximos repartos para la reposición.");
  const p = conn.prepare("SELECT * FROM orders WHERE id = ?").get(c.order_id) as Record<string, unknown>;
  const token = crypto.randomBytes(12).toString("base64url").slice(0, 16);
  const res = conn
    .prepare(
      `INSERT INTO orders (status,token,customer_id,contact_name,address,zone,delivery_date,delivery_window,notes,payment_method,subtotal,shipping,credit_applied,total,substitution,created_at,replacement_claim_id)
       VALUES ('creado',?,?,?,?,?,?,?,?,?,0,0,0,0,'reintegrar',?,?)`,
    )
    .run(token, p.customer_id, p.contact_name, p.address, p.zone, date, p.delivery_window, `Reposición del reclamo de ${p.number}`, p.payment_method, sqlTime(now), c.id);
  const id = Number(res.lastInsertRowid);
  const number = `V-${String(id).padStart(4, "0")}`;
  conn.prepare("UPDATE orders SET number = ? WHERE id = ?").run(number, id);
  conn.prepare("INSERT INTO order_events (order_id, from_status, to_status, actor_kind, actor_id, reason) VALUES (?,NULL,'creado',?,?,?)").run(id, actor.kind, actor.id, `reposición reclamo #${c.id}`);
  // Precio 0: un ajuste de peso sobre la reposición no puede generar saldo.
  conn.prepare("INSERT INTO order_items (order_id,product_id,name,unit,storage,price,qty,amount) VALUES (?,?,?,?,?,0,?,0)").run(id, c.product_id, c.product, c.unit, c.storage, c.qty);
  const t = transition(id, "pagado", actor, { amount: 0, reason: "reposición sin cargo", now });
  if (!t.ok) throw new Error(t.error);
  return number;
}

/**
 * Devolución al medio de pago (DEV-07): solo admin. Hasta integrar Mercado Pago, transferencia manual con comprobante;
 * la clave del comprobante es única, así que repetir no devuelve dos veces. Nunca más que lo aprobado.
 */
export function recordRefund(claimId: number, input: { receiptRef: string }, actor: Actor): { ok: true } | { ok: false; error: string } {
  if (!(actor.kind === "staff" && actor.role === "admin")) return { ok: false, error: "Solo el admin registra devoluciones." };
  const ref = input.receiptRef.trim().toUpperCase().replace(/\s+/g, "");
  if (ref.length < 4 || ref.length > 60) return { ok: false, error: "Falta el número de comprobante." };
  const conn = db();
  try {
    return conn.transaction(() => {
      const c = conn.prepare("SELECT id, status, order_id, amount FROM claims WHERE id = ?").get(claimId) as { id: number; status: string; order_id: number; amount: number } | undefined;
      if (!c) return { ok: false as const, error: "El reclamo no existe." };
      if (c.status !== "abierto") return { ok: false as const, error: "Ese reclamo ya está resuelto." };
      conn
        .prepare("INSERT INTO refunds (claim_id, order_id, amount, method, manual_key, receipt_ref, actor_id) VALUES (?,?,?,'transferencia',?,?,?)")
        .run(c.id, c.order_id, c.amount, `transferencia:${ref}`, ref, actor.id);
      conn.prepare("UPDATE claims SET status = 'resuelto', resolution = 'reembolso', resolved_by = ?, resolved_at = datetime('now') WHERE id = ?").run(actor.id, c.id);
      const product = (conn.prepare("SELECT i.name FROM claims k JOIN order_items i ON i.id = k.item_id WHERE k.id = ?").get(c.id) as { name: string } | undefined)?.name;
      enqueue(conn, c.order_id, "reembolso", `claim:${c.id}`, { amount: c.amount, item: product });
      return { ok: true as const };
    })();
  } catch (e) {
    if (/UNIQUE/.test((e as Error).message)) return { ok: false, error: "Ese comprobante ya está registrado." };
    return { ok: false, error: (e as Error).message };
  }
}

/** Historial de un cliente para decidir (DEV-08): pedidos, reclamos y lo acreditado por reclamos. */
export function customerHistory(customerId: number) {
  const conn = db();
  const orders = (conn.prepare("SELECT COUNT(*) AS n FROM orders WHERE customer_id = ? AND status = 'entregado'").get(customerId) as { n: number }).n;
  const claims = conn
    .prepare("SELECT status, COUNT(*) AS n, COALESCE(SUM(amount),0) AS amount FROM claims WHERE customer_id = ? AND kind != 'arrepentimiento' GROUP BY status")
    .all(customerId) as { status: string; n: number; amount: number }[];
  const credited = (conn.prepare("SELECT COALESCE(SUM(amount),0) AS s FROM credits WHERE customer_id = ? AND op_key LIKE 'claim:%'").get(customerId) as { s: number }).s;
  return { delivered: orders, claims, credited };
}

/** Otras incidencias del día a día (FO §4.1): entregas fallidas sin resolver y faltantes del armado. */
export function openIncidents() {
  const conn = db();
  const failed = conn
    .prepare(
      `SELECT o.id, o.number, o.delivery_date, a.reason, a.created_at FROM orders o
       JOIN delivery_attempts a ON a.id = (SELECT MAX(id) FROM delivery_attempts WHERE order_id = o.id)
       WHERE o.status = 'fallido' ORDER BY a.created_at DESC LIMIT 100`,
    )
    .all() as { id: number; number: string; delivery_date: string; reason: string; created_at: string }[];
  const shortages = conn
    .prepare(
      `SELECT o.id, o.number, i.name, bi.qty, bi.note, bi.resolved_at FROM bag_items bi JOIN bags b ON b.id = bi.bag_id
       JOIN order_items i ON i.id = bi.item_id JOIN orders o ON o.id = i.order_id
       WHERE bi.state IN ('falta','reemplazado') ORDER BY bi.resolved_at DESC LIMIT 100`,
    )
    .all() as { id: number; number: string; name: string; qty: number; note: string; resolved_at: string }[];
  return { failed, shortages };
}
