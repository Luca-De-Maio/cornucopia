// Acceso a datos. Solo se importa desde el servidor.
import crypto from "node:crypto";
import {
  DAY_CAPACITY,
  MAX_ADDONS,
  MAX_ORDERS_PER_IP_HOUR,
  MAX_ORDERS_PER_PHONE_DAY,
  PAY_WINDOW_HOURS,
  PAYMENT_METHODS,
  PUBLIC_LINK_DAYS,
  SUBSTITUTIONS,
  WINDOWS,
  ZONES,
  type PaymentMethod,
  type Status,
  type Substitution,
} from "./config";
import { db } from "./db";
import { consolidate, cutoffAt, deliveryDates, quote, validQty, weightAdjustment } from "./logic";
import { enqueue } from "./notifier";
import { audit, SYSTEM, transition, type Actor } from "./orders";
import { absorbCharges, syncCharge } from "./reajuste";
import { ensureBags } from "./bags";
import { CANASTA } from "./seed";
import type { Order, OrderItem, Product } from "./types";

const ORDER_SELECT = `
  SELECT o.*, COALESCE(o.contact_name, c.name) AS name, c.phone, c.verified_at AS customer_verified_at
  FROM orders o JOIN customers c ON c.id = o.customer_id`;

export function listProducts(activeOnly = true): Product[] {
  return db()
    .prepare(`SELECT * FROM products ${activeOnly ? "WHERE active = 1" : ""} ORDER BY sort, name`)
    .all() as Product[];
}

export function canasta(): { productId: number; qty: number }[] {
  const bySlug = new Map(listProducts().map((p) => [p.slug, p.id]));
  return CANASTA.filter((c) => bySlug.has(c.slug)).map((c) => ({ productId: bySlug.get(c.slug)!, qty: c.qty }));
}

export function normalizePhone(raw: string): string {
  return raw.replace(/\D/g, "");
}

export function customerCredit(customerId: number): number {
  const r = db().prepare("SELECT COALESCE(SUM(amount),0) AS s FROM credits WHERE customer_id = ?").get(customerId) as { s: number };
  return r.s;
}

export interface NewOrder {
  name: string;
  phone: string;
  address: string;
  zone: string;
  deliveryDate: string;
  window: string;
  payment: string;
  notes: string;
  items: { productId: number; qty: number }[];
  /** Qué hacer si falta algo. Por defecto, devolver la plata (FO §5). */
  substitution?: string;
  /** UUID generado al abrir el checkout (FO §6.6). Opcional solo para scripts y tests de datos. */
  checkoutKey?: string;
  /** IP del visitante según el proxy de la plataforma. Se guarda solo su hash. */
  ip?: string;
  /** Versión de términos y privacidad que aceptó el cliente (P06). */
  termsVersion?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const sqlTime = (d: Date) => d.toISOString().replace("T", " ").slice(0, 19);
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
export const hashIp = (ip: string) => sha(`${process.env.IP_HASH_SALT ?? "verdu-ip"}:${ip}`);

export type CreateResult = { ok: true; number: string; token: string } | { ok: false; error: string };

export function createOrder(input: NewOrder, now = new Date()): CreateResult {
  const phone = normalizePhone(input.phone);
  if (input.name.trim().length < 2) return { ok: false, error: "Falta el nombre." };
  if (phone.length < 8) return { ok: false, error: "El teléfono no es válido." };
  if (input.address.trim().length < 5) return { ok: false, error: "Falta la dirección." };
  if (!ZONES.includes(input.zone)) return { ok: false, error: "Elegí una zona." };
  if (!deliveryDates(now).includes(input.deliveryDate)) return { ok: false, error: "Esa fecha de entrega ya cerró. Elegí otra." };
  if (!WINDOWS.includes(input.window)) return { ok: false, error: "Elegí una ventana horaria." };
  if (!(input.payment in PAYMENT_METHODS)) return { ok: false, error: "Elegí cómo pagar." };
  if (input.items.length === 0) return { ok: false, error: "El carrito está vacío." };
  if (input.items.length > 60) return { ok: false, error: "Demasiados productos en un pedido." };
  const substitution = (input.substitution || "reintegrar") as Substitution;
  if (!(substitution in SUBSTITUTIONS)) return { ok: false, error: "Elegí qué hacemos si falta algo." };
  if (input.checkoutKey !== undefined && !UUID.test(input.checkoutKey))
    return { ok: false, error: "Se venció la página del checkout. Recargala e intentá de nuevo." };
  if (new Set(input.items.map((i) => i.productId)).size !== input.items.length) return { ok: false, error: "Hay productos repetidos en el carrito." };

  const products = new Map(listProducts().map((p) => [p.id, p]));
  const lines: { product: Product; qty: number }[] = [];
  for (const it of input.items) {
    const p = products.get(it.productId);
    if (!p) return { ok: false, error: "Un producto ya no está disponible. Revisá el carrito." };
    if (!validQty(it.qty, p.step)) return { ok: false, error: `Cantidad inválida para ${p.name}.` };
    lines.push({ product: p, qty: it.qty });
  }

  // Huella de lo que se pidió: el mismo UUID con otro contenido no devuelve el pedido de nadie.
  const payloadHash = sha(
    JSON.stringify([phone, input.name.trim(), input.address.trim(), input.zone, input.deliveryDate, input.window, input.payment,
      input.notes.trim().slice(0, 500), substitution, [...input.items].sort((a, b) => a.productId - b.productId).map((i) => [i.productId, i.qty])]),
  );
  const ipHash = input.ip ? hashIp(input.ip) : null;
  const created = sqlTime(now);
  const expires = new Date(Math.min(now.getTime() + PAY_WINDOW_HOURS * 3_600_000, cutoffAt(input.deliveryDate).getTime()));

  const conn = db();
  return conn.transaction((): CreateResult => {
    // Doble clic o reintento: mismo UUID y mismo contenido → el mismo pedido, sin crear otro.
    if (input.checkoutKey) {
      const prev = conn.prepare("SELECT number, token, payload_hash FROM orders WHERE checkout_key = ?").get(input.checkoutKey) as
        | { number: string; token: string; payload_hash: string }
        | undefined;
      if (prev) {
        if (prev.payload_hash === payloadHash) return { ok: true, number: prev.number, token: prev.token };
        return { ok: false, error: "Se venció la página del checkout. Recargala e intentá de nuevo." };
      }
    }
    // Límites (FO §6.6), dentro de la transacción: SQLite serializa las escrituras, así que dos pedidos a la vez no los pasan.
    const recentPhone = conn
      .prepare("SELECT COUNT(*) AS n FROM orders o JOIN customers c ON c.id = o.customer_id WHERE c.phone = ? AND o.created_at > ?")
      .get(phone, sqlTime(new Date(now.getTime() - 24 * 3_600_000))) as { n: number };
    if (recentPhone.n >= MAX_ORDERS_PER_PHONE_DAY) return { ok: false, error: "Ya hiciste muchos pedidos hoy con este teléfono. Escribinos por WhatsApp." };
    if (ipHash) {
      const recentIp = conn
        .prepare("SELECT COUNT(*) AS n FROM orders WHERE ip_hash = ? AND created_at > ?")
        .get(ipHash, sqlTime(new Date(now.getTime() - 3_600_000))) as { n: number };
      if (recentIp.n >= MAX_ORDERS_PER_IP_HOUR) return { ok: false, error: "Demasiados pedidos desde esta conexión. Probá en un rato." };
    }
    const taken = conn
      .prepare("SELECT COUNT(*) AS n FROM orders WHERE delivery_date = ? AND status != 'cancelado'")
      .get(input.deliveryDate) as { n: number };
    if (taken.n >= DAY_CAPACITY) return { ok: false, error: "Ese día ya está completo. Elegí otra fecha." };

    // Un teléfono que ya existe no se pisa: nombre, dirección y zona del perfil quedan como estaban.
    // El pedido guarda su propio nombre, dirección y zona.
    conn
      .prepare(`INSERT INTO customers (phone,name,address,zone) VALUES (?,?,?,?) ON CONFLICT(phone) DO NOTHING`)
      .run(phone, input.name.trim(), input.address.trim(), input.zone);
    const customer = conn.prepare("SELECT id, verified_at FROM customers WHERE phone = ?").get(phone) as {
      id: number;
      verified_at: string | null;
    };
    const customerId = customer.id;
    // Saldo a favor o deuda: solo con el número verificado. Escribir un teléfono ajeno no da acceso a su saldo.
    const q = quote(lines, customer.verified_at ? customerCredit(customerId) : 0);
    const token = crypto.randomBytes(12).toString("base64url");
    const res = conn
      .prepare(
        `INSERT INTO orders (status,token,customer_id,contact_name,address,zone,delivery_date,delivery_window,notes,payment_method,subtotal,shipping,credit_applied,total,
           checkout_key,payload_hash,ip_hash,substitution,expires_at,created_at,terms_version,consent_at)
         VALUES ('creado',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(token, customerId, input.name.trim(), input.address.trim(), input.zone, input.deliveryDate, input.window, input.notes.trim().slice(0, 500), input.payment, q.subtotal, q.shipping, q.creditApplied, q.total,
        input.checkoutKey ?? null, payloadHash, ipHash, substitution, expires.toISOString(), created,
        input.termsVersion ?? null, input.termsVersion ? now.toISOString() : null);
    const orderId = Number(res.lastInsertRowid);
    const number = `V-${String(orderId).padStart(4, "0")}`;
    conn.prepare("UPDATE orders SET number = ? WHERE id = ?").run(number, orderId);
    const ev = conn
      .prepare("INSERT INTO order_events (order_id, from_status, to_status, actor_kind, actor_id, reason) VALUES (?,NULL,'creado','cliente',?,'checkout')")
      .run(orderId, `cliente:${customerId}`);
    const insItem = conn.prepare(
      `INSERT INTO order_items (order_id,product_id,name,unit,storage,price,qty,amount) VALUES (?,?,?,?,?,?,?,?)`,
    );
    for (const l of lines) {
      insItem.run(orderId, l.product.id, l.product.name, l.product.unit, l.product.storage, l.product.price, l.qty, Math.round(l.product.price * l.qty));
    }
    if (q.creditApplied !== 0) {
      conn
        .prepare("INSERT INTO credits (customer_id,order_id,amount,reason,actor_kind,actor_id,op_key) VALUES (?,?,?,?,'cliente',?,?)")
        .run(customerId, orderId, -q.creditApplied, q.creditApplied > 0 ? "saldo usado" : "deuda cobrada", `cliente:${customerId}`, `order-credit:${orderId}`);
      // La deuda (de un reajuste) se cobra dentro de este pedido: su obligación aparte ya no se puede pagar.
      if (q.creditApplied < 0) absorbCharges(conn, customerId, { kind: "cliente", id: `cliente:${customerId}` }, now);
    }
    enqueue(conn, orderId, "creado", `event:${ev.lastInsertRowid}`);
    return { ok: true, number, token };
  })();
}

/** Valida productos y cantidades contra la base. Del navegador solo vienen productId y qty. */
function parseLines(items: { productId: number; qty: number }[]): { ok: true; lines: { product: Product; qty: number }[] } | { ok: false; error: string } {
  if (items.length === 0) return { ok: false, error: "No elegiste productos." };
  if (items.length > 60) return { ok: false, error: "Demasiados productos en un pedido." };
  if (new Set(items.map((i) => i.productId)).size !== items.length) return { ok: false, error: "Hay productos repetidos." };
  const products = new Map(listProducts().map((p) => [p.id, p]));
  const lines: { product: Product; qty: number }[] = [];
  for (const it of items) {
    const p = products.get(it.productId);
    if (!p) return { ok: false, error: "Un producto ya no está disponible." };
    if (!validQty(it.qty, p.step)) return { ok: false, error: `Cantidad inválida para ${p.name}.` };
    lines.push({ product: p, qty: it.qty });
  }
  return { ok: true, lines };
}

export type AddOnCheck = { ok: true; parent: Order } | { ok: false; error: string };

/** ¿Se le pueden sumar productos a este pedido? (AGR-01/04). */
export function canAddOn(parentId: number, now = new Date()): AddOnCheck {
  const conn = db();
  const parent = conn.prepare(`${ORDER_SELECT} WHERE o.id = ?`).get(parentId) as Order | undefined;
  if (!parent) return { ok: false, error: "El pedido no existe." };
  if (parent.parent_id) return { ok: false, error: "A un agregado no se le pueden sumar productos: sumalos al pedido original." };
  if (parent.status !== "pagado") return { ok: false, error: "Solo se pueden sumar productos a un pedido pagado." };
  if (!deliveryDates(now).includes(parent.delivery_date)) return { ok: false, error: "Ya pasó el cierre de pedidos para esa entrega." };
  const n = (conn.prepare("SELECT COUNT(*) AS n FROM orders WHERE parent_id = ? AND status != 'cancelado'").get(parentId) as { n: number }).n;
  if (n >= MAX_ADDONS) return { ok: false, error: `Este pedido ya tiene ${MAX_ADDONS} agregados.` };
  return { ok: true, parent };
}

/**
 * Pedido agregado (AGR-02/03/06): hereda cliente, dirección, fecha y ventana del padre desde la base; el que pide no
 * los puede cambiar. Sin envío ni mínimo, sin usar saldo, se paga aparte. Número visible: el del padre + «-A1».
 */
export function createAddOn(
  parentId: number,
  items: { productId: number; qty: number }[],
  actor: Actor,
  opts: { checkoutKey?: string; now?: Date } = {},
): CreateResult {
  const now = opts.now ?? new Date();
  if (opts.checkoutKey !== undefined && !UUID.test(opts.checkoutKey)) return { ok: false, error: "Se venció la página. Recargala e intentá de nuevo." };
  const parsed = parseLines(items);
  if (!parsed.ok) return parsed;
  const conn = db();
  return conn.transaction((): CreateResult => {
    const payloadHash = sha(JSON.stringify(["agregado", parentId, [...items].sort((a, b) => a.productId - b.productId).map((i) => [i.productId, i.qty])]));
    if (opts.checkoutKey) {
      const prev = conn.prepare("SELECT number, token, payload_hash FROM orders WHERE checkout_key = ?").get(opts.checkoutKey) as
        | { number: string; token: string; payload_hash: string }
        | undefined;
      if (prev) return prev.payload_hash === payloadHash ? { ok: true, number: prev.number, token: prev.token } : { ok: false, error: "Se venció la página. Recargala e intentá de nuevo." };
    }
    // Se revalida dentro de la transacción: dos agregados a la vez no pasan el máximo.
    const check = canAddOn(parentId, now);
    if (!check.ok) return check;
    const p = check.parent;
    const subtotal = parsed.lines.reduce((s, l) => s + Math.round(l.product.price * l.qty), 0);
    const k = (conn.prepare("SELECT COUNT(*) AS n FROM orders WHERE parent_id = ?").get(parentId) as { n: number }).n + 1;
    const number = `${p.number}-A${k}`;
    const token = crypto.randomBytes(12).toString("base64url");
    const expires = new Date(Math.min(now.getTime() + PAY_WINDOW_HOURS * 3_600_000, cutoffAt(p.delivery_date).getTime()));
    const raw = conn.prepare("SELECT contact_name, terms_version FROM orders WHERE id = ?").get(parentId) as { contact_name: string | null; terms_version: string | null };
    const res = conn
      .prepare(
        `INSERT INTO orders (number,status,token,customer_id,contact_name,address,zone,delivery_date,delivery_window,notes,payment_method,subtotal,shipping,credit_applied,total,
           checkout_key,payload_hash,substitution,expires_at,created_at,terms_version,consent_at,parent_id)
         VALUES (?,'creado',?,?,?,?,?,?,?,'',?,?,0,0,?,?,?,?,?,?,?,?,?)`,
      )
      .run(number, token, p.customer_id, raw.contact_name ?? p.name, p.address, p.zone, p.delivery_date, p.delivery_window, p.payment_method, subtotal, subtotal,
        opts.checkoutKey ?? null, payloadHash, p.substitution, expires.toISOString(), sqlTime(now), raw.terms_version, raw.terms_version ? now.toISOString() : null, parentId);
    const orderId = Number(res.lastInsertRowid);
    const ev = conn
      .prepare("INSERT INTO order_events (order_id, from_status, to_status, actor_kind, actor_id, reason) VALUES (?,NULL,'creado',?,?,?)")
      .run(orderId, actor.kind, actor.id, `agregado de ${p.number}`);
    const insItem = conn.prepare(`INSERT INTO order_items (order_id,product_id,name,unit,storage,price,qty,amount) VALUES (?,?,?,?,?,?,?,?)`);
    for (const l of parsed.lines)
      insItem.run(orderId, l.product.id, l.product.name, l.product.unit, l.product.storage, l.product.price, l.qty, Math.round(l.product.price * l.qty));
    enqueue(conn, orderId, "creado", `event:${ev.lastInsertRowid}`);
    return { ok: true, number, token };
  })();
}

export function getOrderByNumber(number: string): number | null {
  return (db().prepare("SELECT id FROM orders WHERE number = ?").get(number) as { id: number } | undefined)?.id ?? null;
}

export function childOrders(parentId: number): Order[] {
  return db().prepare(`${ORDER_SELECT} WHERE o.parent_id = ? ORDER BY o.id`).all(parentId) as Order[];
}

export function getOrderPublic(number: string, token: string, now = new Date()): { order: Order; items: OrderItem[] } | null {
  if (!/^V-\d{4,}(-A\d)?$/.test(number) || !/^[A-Za-z0-9_-]{16}$/.test(token)) return null;
  const order = db().prepare(`${ORDER_SELECT} WHERE o.number = ?`).get(number) as Order | undefined;
  // Comparación en tiempo constante; un número sin su token no muestra nada.
  if (!order || !crypto.timingSafeEqual(Buffer.from(sha(order.token)), Buffer.from(sha(token)))) return null;
  // El link deja de servir 30 días después de entregado.
  const done = order.delivered_at ? new Date(`${order.delivered_at.replace(" ", "T")}Z`).getTime() : null;
  if (done !== null && now.getTime() - done > PUBLIC_LINK_DAYS * 86_400_000) return null;
  return { order, items: orderItems(order.id) };
}

export function getOrder(id: number): { order: Order; items: OrderItem[]; credit: number } | null {
  const order = db().prepare(`${ORDER_SELECT} WHERE o.id = ?`).get(id) as Order | undefined;
  if (!order) return null;
  return { order, items: orderItems(id), credit: customerCredit(order.customer_id) };
}

/** Ítems en orden de recolección (ARM-02): lo duro y pesado primero, frío después, hojas y huevos al final. */
export function orderItemsPicking(orderId: number): OrderItem[] {
  return db()
    .prepare("SELECT i.* FROM order_items i LEFT JOIN products p ON p.id = i.product_id WHERE i.order_id = ? ORDER BY COALESCE(p.pick_order, 0), i.id")
    .all(orderId) as OrderItem[];
}

export function orderItems(orderId: number): OrderItem[] {
  return db().prepare("SELECT * FROM order_items WHERE order_id = ? ORDER BY id").all(orderId) as OrderItem[];
}

export function listOrders(date: string, includeCancelled = true): Order[] {
  return db()
    .prepare(
      `${ORDER_SELECT} WHERE o.delivery_date = ? ${includeCancelled ? "" : "AND o.status != 'cancelado'"}
       ORDER BY o.route_order IS NULL, o.route_order, o.zone, o.id`,
    )
    .all(date) as Order[];
}

export function orderDates(): string[] {
  return (db().prepare("SELECT DISTINCT delivery_date d FROM orders ORDER BY d DESC LIMIT 12").all() as { d: string }[]).map((r) => r.d);
}

export function itemsForDate(date: string): (OrderItem & { order_number: string })[] {
  return db()
    .prepare(
      `SELECT i.*, o.number AS order_number FROM order_items i JOIN orders o ON o.id = i.order_id
       WHERE o.delivery_date = ? AND o.status IN (${OPERATIVE.map(() => "?").join(",")}) ORDER BY o.id, i.id`,
    )
    .all(date, ...OPERATIVE) as (OrderItem & { order_number: string })[];
}

export function purchaseList(date: string) {
  const products = new Map(listProducts(false).map((p) => [p.id, p]));
  const rows = itemsForDate(date)
    .filter((i) => products.has(i.product_id))
    .map((i) => ({ product: products.get(i.product_id)!, qty: i.qty }));
  return consolidate(rows);
}

/** Estados que entran a la lista de compra: confirmados al cierre del día y lo que siguió después (FO §1). */
export const OPERATIVE: readonly Status[] = ["confirmado", "en_armado", "armado", "en_reparto", "entregado", "fallido", "reprogramado"];

/**
 * Cierre manual del día (interino hasta el job de P05): los pagados pasan a confirmado y los que siguen sin pagar
 * se cancelan con motivo. Devuelve cuántos de cada uno.
 */
/**
 * Cierre del día (FO §8): pagados → confirmados, sin pagar → cancelados. Lo hace siempre el sistema; si lo dispara
 * un admin desde el back office, su id queda en el actor («sistema / cierre:staff:N»). Repetirlo no hace nada.
 */
export function closeDay(date: string, trigger: Actor): { confirmados: number; cancelados: number } {
  const actor: Actor = { kind: "sistema", id: trigger.kind === "sistema" ? trigger.id : `cierre:${trigger.id}` };
  const conn = db();
  return conn.transaction(() => {
    const rows = conn.prepare("SELECT id, status FROM orders WHERE delivery_date = ? AND status IN ('pagado','creado')").all(date) as {
      id: number;
      status: Status;
    }[];
    let confirmados = 0;
    let cancelados = 0;
    for (const r of rows) {
      const res =
        r.status === "pagado"
          ? transition(r.id, "confirmado", actor, { reason: "cierre del día" })
          : transition(r.id, "cancelado", actor, { reason: "sin pago al cierre del día" });
      if (!res.ok) throw new Error(res.error);
      if (r.status === "pagado") confirmados++;
      else cancelados++;
    }
    // Bolsas sugeridas para cada familia confirmada (FO §3.3), una sola vez.
    const roots = conn.prepare("SELECT id FROM orders WHERE delivery_date = ? AND parent_id IS NULL AND status = 'confirmado'").all(date) as { id: number }[];
    for (const r of roots) ensureBags(r.id, actor);
    return { confirmados, cancelados };
  })();
}

export interface Notice {
  id: number;
  order_id: number | null;
  number: string | null;
  kind: string;
  to_phone: string;
  body: string;
  status: string;
  created_at: string;
}

export function pendingNotices(): Notice[] {
  return db()
    .prepare(
      `SELECT n.id, n.order_id, o.number, n.kind, n.to_phone, n.body, n.status, n.created_at
       FROM notifications n LEFT JOIN orders o ON o.id = n.order_id WHERE n.status = 'pendiente' ORDER BY n.id LIMIT 200`,
    )
    .all() as Notice[];
}

/** Marca un aviso como mandado (o descartado). Devuelve el aviso para abrir WhatsApp, o null si ya se había hecho. */
export function handleNotice(noticeId: number, status: "enviado" | "descartado", actor: Actor): Notice | null {
  const conn = db();
  return conn.transaction(() => {
    const n = conn.prepare("SELECT * FROM notifications WHERE id = ? AND status = 'pendiente'").get(noticeId) as Notice | undefined;
    if (!n) return null;
    conn.prepare("UPDATE notifications SET status = ?, handled_at = datetime('now'), handled_by = ? WHERE id = ?").run(status, actor.id, noticeId);
    return n;
  })();
}

/** Número de factura cargado a mano (la factura se hace en ARCA; la integración DIF-07 sigue apagada). */
export function setInvoiceNumber(orderId: number, raw: string, actor: Actor): { ok: true } | { ok: false; error: string } {
  const value = raw.trim().toUpperCase();
  if (value && !/^[ABCE]?\s?\d{4,5}-\d{8}$/.test(value)) return { ok: false, error: "Formato: 0002-00000014 (con o sin letra adelante)." };
  const conn = db();
  const prev = conn.prepare("SELECT invoice_number FROM orders WHERE id = ?").get(orderId) as { invoice_number: string | null } | undefined;
  if (!prev) return { ok: false, error: "El pedido no existe." };
  try {
    conn.prepare("UPDATE orders SET invoice_number = ? WHERE id = ?").run(value || null, orderId);
  } catch {
    return { ok: false, error: "Ese número de factura ya está en otro pedido." };
  }
  audit(actor, "order", orderId, "factura", { invoice_number: prev.invoice_number }, { invoice_number: value || null });
  return { ok: true };
}

/** Cancela los pedidos sin pagar que vencieron (2 h o el cierre). Idempotente. */
export function expireOrders(now = new Date()): number {
  const rows = db().prepare("SELECT id FROM orders WHERE status = 'creado' AND expires_at IS NOT NULL AND expires_at <= ?").all(now.toISOString()) as { id: number }[];
  let n = 0;
  for (const r of rows) if (transition(r.id, "cancelado", SYSTEM, { reason: "venció sin pago", now }).ok) n++;
  return n;
}

/** Job programado: vence impagos y cierra cada fecha cuyo cierre ya pasó. Sin datos personales en la respuesta. */
export function runCutoffJob(now = new Date()): { vencidos: number; fechas: string[]; confirmados: number; cancelados: number } {
  const vencidos = expireOrders(now);
  const dates = (db().prepare("SELECT DISTINCT delivery_date AS d FROM orders WHERE status IN ('pagado','creado')").all() as { d: string }[])
    .map((r) => r.d)
    .filter((d) => cutoffAt(d).getTime() <= now.getTime());
  let confirmados = 0;
  let cancelados = 0;
  for (const d of dates) {
    const r = closeDay(d, SYSTEM);
    confirmados += r.confirmados;
    cancelados += r.cancelados;
  }
  return { vencidos, fechas: dates, confirmados, cancelados };
}

export function setRouteOrder(orderId: number, n: number | null): void {
  db().prepare("UPDATE orders SET route_order = ? WHERE id = ?").run(n, orderId);
}

/** Estados en los que se puede pesar: confirmado al cierre (o ya armado, para corregir). FO §1. */
/** Se pesa en la estación (en_armado) o se corrige después de armado. */
export const WEIGHABLE: readonly string[] = ["en_armado", "armado"];

/**
 * Guarda el peso real de cada ítem por kilo y calcula el ajuste.
 * El saldo es un libro: si el ajuste cambia, se agrega una fila que compensa la diferencia con lo ya
 * registrado para este pedido. Nunca se borra ni se edita una fila de credits (FO §6.3).
 */
export function saveWeights(orderId: number, weights: Record<number, number | null>, actor: Actor): number {
  const conn = db();
  return conn.transaction(() => {
    const found = getOrder(orderId);
    if (!found) throw new Error("Pedido inexistente");
    if (!WEIGHABLE.includes(found.order.status)) throw new Error("El pedido se arma en la estación por bolsa; acá solo se corrigen pesos de un pedido armado.");
    const known = new Set(found.items.map((i) => i.id));
    for (const k of Object.keys(weights)) if (!known.has(Number(k))) throw new Error("Ítem de otro pedido");
    let total = 0;
    const before = found.items.filter((i) => i.unit === "kg").map((i) => ({ item: i.id, real_kg: i.real_kg }));
    const upd = conn.prepare("UPDATE order_items SET real_kg = ?, adjustment = ? WHERE id = ? AND order_id = ?");
    for (const it of found.items) {
      if (it.unit !== "kg") continue;
      const real = it.id in weights ? weights[it.id] : it.real_kg;
      const adj = weightAdjustment(it.unit, it.price, it.qty, real);
      upd.run(real, adj, it.id, orderId);
      total += adj;
    }
    conn.prepare("UPDATE orders SET adjustment = ? WHERE id = ?").run(total, orderId);
    // El cliente debe (ajuste positivo) → saldo negativo, y al revés.
    const booked = (
      conn
        .prepare("SELECT COALESCE(SUM(amount),0) AS s FROM credits WHERE order_id = ? AND reason IN ('ajuste de peso','ajuste de peso (corrección)')")
        .get(orderId) as { s: number }
    ).s;
    const delta = -total - booked;
    if (delta !== 0) {
      conn
        .prepare("INSERT INTO credits (customer_id,order_id,amount,reason,actor_kind,actor_id) VALUES (?,?,?,?,?,?)")
        .run(found.order.customer_id, orderId, delta, booked === 0 ? "ajuste de peso" : "ajuste de peso (corrección)", actor.kind, actor.id);
    }
    const after = found.items.filter((i) => i.unit === "kg").map((i) => ({ item: i.id, real_kg: i.id in weights ? weights[i.id] : i.real_kg }));
    audit(actor, "order", orderId, "pesos", before, { items: after, ajuste: total });
    // Reajuste cobrable: emite, corrige o anula la obligación según lo que quedó en el libro (REA-01/02).
    syncCharge(conn, orderId, actor);
    if (found.order.status === "en_armado") {
      // Cerrar la última bolsa lo hace el armador; el cambio de estado lo registra el sistema (FO §1).
      const r = transition(orderId, "armado", { kind: "sistema", id: `bolsas:${actor.id}` }, { reason: "bolsas cerradas" });
      if (!r.ok) throw new Error(r.error);
    }
    return total;
  })();
}

/** Marca que alguien del negocio verificó por WhatsApp que el número es del cliente. Desde ahí usa su saldo. */
export function verifyCustomer(customerId: number, actor: Actor): void {
  const conn = db();
  conn.transaction(() => {
    const before = conn.prepare("SELECT verified_at FROM customers WHERE id = ?").get(customerId) as { verified_at: string | null } | undefined;
    if (!before) throw new Error("Cliente inexistente");
    if (before.verified_at) return;
    conn.prepare("UPDATE customers SET verified_at = datetime('now') WHERE id = ?").run(customerId);
    audit(actor, "customer", customerId, "verificado por WhatsApp", before, { verificado: true });
  })();
}

export function updateProduct(
  id: number,
  f: { price: number; supplier: string; bulto_qty: number; bulto_label: string; active: boolean },
  actor: Actor,
): void {
  if (!Number.isInteger(f.price) || f.price <= 0) throw new Error("Precio inválido");
  if (!(f.bulto_qty > 0)) throw new Error("Bulto inválido");
  const conn = db();
  conn.transaction(() => {
    const before = conn.prepare("SELECT price, supplier, bulto_qty, bulto_label, active FROM products WHERE id = ?").get(id);
    if (!before) throw new Error("Producto inexistente");
    conn
      .prepare("UPDATE products SET price=?, supplier=?, bulto_qty=?, bulto_label=?, active=? WHERE id=?")
      .run(f.price, f.supplier.trim(), f.bulto_qty, f.bulto_label.trim(), f.active ? 1 : 0, id);
    audit(actor, "product", id, "editar", before, { ...f, active: f.active ? 1 : 0 });
  })();
}

export function isPaymentMethod(v: string): v is PaymentMethod {
  return v in PAYMENT_METHODS;
}
