// P05: checkout seguro (sin navegador). Idempotencia, límites, cupo, cierre, vencimiento y link público.
import { expect, test } from "@playwright/test";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DAY_CAPACITY, MAX_ORDERS_PER_IP_HOUR, MAX_ORDERS_PER_PHONE_DAY } from "../src/lib/config";
import * as data from "../src/lib/data";
import { db } from "../src/lib/db";
import { cutoffAt, deliveryDates } from "../src/lib/logic";
import { SHARED_ADMIN as ADMIN, orderEvents, SYSTEM, transition } from "../src/lib/orders";

if (!process.env.DB_PATH?.includes("verdu-")) {
  process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "verdu-checkout-")), "c.db");
}

// Fechas fijas y lejanas, así no chocan con los pedidos de los otros archivos que usan la base.
const NOW = new Date("2031-03-03T15:00:00Z"); // lunes 3/3/2031, 12:00 en Buenos Aires
const DATE = deliveryDates(NOW, 1)[0]; // jueves 6/3/2031
let seq = 0;
const phone = () => `11 4${String(Date.now()).slice(-3)} ${String(++seq).padStart(4, "0")}`;
const papa = () => data.listProducts().find((p) => p.slug === "papa")!;

function order(over: Partial<data.NewOrder> = {}, now = NOW) {
  return data.createOrder(
    {
      name: "Checkout", phone: phone(), address: "Gorriti 4500", zone: "Palermo", deliveryDate: DATE, window: "15 a 17 h",
      payment: "transferencia", notes: "", items: [{ productId: papa().id, qty: 2 }], ...over,
    },
    now,
  );
}
const row = (number: string) =>
  db().prepare("SELECT id, total, status, substitution, expires_at, ip_hash FROM orders WHERE number = ?").get(number) as {
    id: number; total: number; status: string; substitution: string; expires_at: string; ip_hash: string | null;
  };

test("FO-§6.6 permite reintentar con el mismo UUID: devuelve el mismo pedido sin crear otro", () => {
  const key = crypto.randomUUID();
  const p = phone();
  const a = order({ checkoutKey: key, phone: p });
  const b = order({ checkoutKey: key, phone: p });
  expect(a.ok && b.ok).toBe(true);
  if (!a.ok || !b.ok) return;
  expect(b).toEqual(a);
  expect((db().prepare("SELECT COUNT(*) AS n FROM orders WHERE checkout_key = ?").get(key) as { n: number }).n).toBe(1);
});

test("FO-§6.6 rechaza el mismo UUID con otro contenido sin revelar el pedido ni su token", () => {
  const key = crypto.randomUUID();
  const a = order({ checkoutKey: key });
  const b = order({ checkoutKey: key, address: "Otra dirección 123" });
  expect(a.ok).toBe(true);
  expect(b).toEqual({ ok: false, error: expect.stringMatching(/Recargala/) });
  expect(JSON.stringify(b)).not.toContain(a.ok ? a.token : "x");
  expect(order({ checkoutKey: "no-es-un-uuid" })).toMatchObject({ ok: false });
});

test("FO-§6.6 rechaza el sexto pedido del mismo teléfono en 24 h y el 21.º de la misma IP en una hora", () => {
  // Otra semana, para no gastar el cupo de DATE.
  const t = new Date("2031-03-10T15:00:00Z");
  const deliveryDate = deliveryDates(t, 1)[0];
  const at = (ms: number) => new Date(t.getTime() + ms);
  const p = phone();
  for (let i = 0; i < MAX_ORDERS_PER_PHONE_DAY; i++) expect(order({ phone: p, deliveryDate }, at(i * 1000)).ok).toBe(true);
  expect(order({ phone: p, deliveryDate }, at(10_000))).toMatchObject({ ok: false, error: /muchos pedidos/ });
  expect(order({ phone: p, deliveryDate }, at(24 * 3_600_000 + 5_000)).ok).toBe(true); // pasadas 24 h, vuelve a poder
  const ip = `10.0.${seq}.7`;
  for (let i = 0; i < MAX_ORDERS_PER_IP_HOUR; i++) expect(order({ ip, deliveryDate }, at(60_000)).ok).toBe(true);
  expect(order({ ip, deliveryDate }, at(60_000))).toMatchObject({ ok: false, error: /conexión/ });
  expect(order({ ip: "10.9.9.9", deliveryDate }, at(60_000)).ok).toBe(true);
  expect(order({ ip, deliveryDate }, at(2 * 3_600_000)).ok).toBe(true); // pasada la hora, vuelve a poder
  // La IP no se guarda: solo su hash.
  const stored = db().prepare("SELECT ip_hash FROM orders WHERE ip_hash IS NOT NULL LIMIT 1").get() as { ip_hash: string };
  expect(stored.ip_hash).toMatch(/^[0-9a-f]{64}$/);
  // Cupo del día: los pedidos activos de DATE no pasan de DAY_CAPACITY.
  const active = (db().prepare("SELECT COUNT(*) AS n FROM orders WHERE delivery_date = ? AND status != 'cancelado'").get(deliveryDate) as { n: number }).n;
  expect(active).toBeLessThanOrEqual(DAY_CAPACITY);
});

test("FO-§6.6 permite el último lugar del cupo y rechaza el siguiente", () => {
  const far = new Date("2031-04-07T15:00:00Z");
  const date = deliveryDates(far, 1)[0];
  const ips = (i: number) => `172.16.${Math.floor(i / 20)}.${i % 20}`;
  for (let i = 0; i < DAY_CAPACITY; i++) expect(order({ deliveryDate: date, ip: ips(i) }, far).ok).toBe(true);
  expect(order({ deliveryDate: date }, far)).toMatchObject({ ok: false, error: /completo/ });
  // Un cancelado libera el lugar.
  const some = db().prepare("SELECT id FROM orders WHERE delivery_date = ? LIMIT 1").get(date) as { id: number };
  expect(transition(some.id, "cancelado", ADMIN, { reason: "liberar cupo", now: far }).ok).toBe(true);
  expect(order({ deliveryDate: date }, far).ok).toBe(true);
});

test("FO-§6.1 permite solo productId y qty: el servidor calcula precio y total", () => {
  const r = order({ items: [{ productId: papa().id, qty: 1.5, price: 1 } as never] });
  if (!r.ok) throw new Error(r.error);
  const o = row(r.number);
  const item = db().prepare("SELECT price, amount FROM order_items WHERE order_id = ?").get(o.id) as { price: number; amount: number };
  expect(item.price).toBe(papa().price);
  expect(item.amount).toBe(Math.round(papa().price * 1.5));
});

test("FO-§6.1 rechaza cantidades inválidas, productos inexistentes o repetidos", () => {
  const id = papa().id;
  for (const items of [[{ productId: id, qty: -1 }], [{ productId: id, qty: 1e9 }], [{ productId: id, qty: 0.33 }], [{ productId: 999999, qty: 1 }], [{ productId: id, qty: 1 }, { productId: id, qty: 1 }]])
    expect(order({ items }), JSON.stringify(items)).toMatchObject({ ok: false });
});

test("FO-§5.0 permite elegir reemplazo; por defecto se devuelve la plata", () => {
  const a = order();
  const b = order({ substitution: "reemplazar" });
  if (!a.ok || !b.ok) throw new Error("checkout");
  expect(row(a.number).substitution).toBe("reintegrar");
  expect(row(b.number).substitution).toBe("reemplazar");
});

test("FO-§5.0 rechaza una opción de reemplazo inventada", () => {
  expect(order({ substitution: "regalame" })).toMatchObject({ ok: false, error: /falta algo/ });
});

test("FO-§8.0 permite pedir a las 20:59 del día anterior y rechaza a las 21:00, con el servidor en UTC", () => {
  const cut = cutoffAt(DATE);
  expect(cut.toISOString()).toBe("2031-03-06T00:00:00.000Z"); // miércoles 5/3 21:00 en Buenos Aires
  expect(order({}, new Date(cut.getTime() - 60_000)).ok).toBe(true);
  expect(order({}, cut)).toMatchObject({ ok: false, error: /cerró/ });
});

test("FO-§8.0 rechaza pagar un pedido vencido y el job lo cancela una sola vez", () => {
  const r = order();
  if (!r.ok) throw new Error(r.error);
  const o = row(r.number);
  expect(o.expires_at).toBe(new Date(NOW.getTime() + 2 * 3_600_000).toISOString());
  const late = new Date(NOW.getTime() + 2 * 3_600_000 + 1000);
  expect(transition(o.id, "pagado", ADMIN, { amount: o.total, now: late })).toMatchObject({ ok: false, error: /venció/ });
  expect(data.expireOrders(late)).toBeGreaterThanOrEqual(1);
  expect(row(r.number).status).toBe("cancelado");
  expect(data.expireOrders(late)).toBe(0);
  expect(orderEvents(o.id).at(-1)).toMatchObject({ actor_kind: "sistema", reason: "venció sin pago" });
});

test("FO-§8.0 permite al job cerrar las fechas vencidas como sistema y es idempotente", () => {
  const r = order({}, new Date(NOW.getTime() + 60_000));
  if (!r.ok) throw new Error(r.error);
  const o = row(r.number);
  expect(transition(o.id, "pagado", ADMIN, { amount: o.total, now: NOW }).ok).toBe(true);
  const after = new Date(cutoffAt(DATE).getTime() + 60_000);
  const first = data.runCutoffJob(after);
  expect(first.fechas).toContain(DATE);
  expect(row(r.number).status).toBe("confirmado");
  expect(orderEvents(o.id).at(-1)).toMatchObject({ actor_kind: "sistema", to_status: "confirmado" });
  expect(data.runCutoffJob(after)).toMatchObject({ confirmados: 0, cancelados: 0 });
});

test("FO-§6.5 permite ver el pedido con número y token, hasta 30 días después de entregado", () => {
  const r = order();
  if (!r.ok) throw new Error(r.error);
  expect(data.getOrderPublic(r.number, r.token)?.order.number).toBe(r.number);
  const o = row(r.number);
  for (const [to, x] of [["pagado", { amount: o.total }], ["confirmado", {}], ["en_armado", {}], ["armado", {}], ["en_reparto", {}], ["entregado", {}]] as const)
    expect(transition(o.id, to, to === "confirmado" || to === "armado" ? SYSTEM : ADMIN, { ...x, now: NOW }).ok, to).toBe(true);
  expect(data.getOrderPublic(r.number, r.token, new Date(Date.now() + 29 * 86_400_000))).not.toBeNull();
});

test("FO-§6.5 rechaza el número solo, un token ajeno o el link a los 31 días de entregado", () => {
  const a = order();
  const b = order();
  if (!a.ok || !b.ok) throw new Error("checkout");
  expect(data.getOrderPublic(a.number, "")).toBeNull();
  expect(data.getOrderPublic(a.number, b.token)).toBeNull();
  expect(data.getOrderPublic(a.number, `${a.token}x`)).toBeNull();
  expect(data.getOrderPublic("V-0001' OR 1=1 --", a.token)).toBeNull();
  const o = row(a.number);
  for (const [to, x] of [["pagado", { amount: o.total }], ["confirmado", {}], ["en_armado", {}], ["armado", {}], ["en_reparto", {}], ["entregado", {}]] as const)
    expect(transition(o.id, to, to === "confirmado" || to === "armado" ? SYSTEM : ADMIN, { ...x, now: NOW }).ok).toBe(true);
  expect(data.getOrderPublic(a.number, a.token, new Date(Date.now() + 31 * 86_400_000))).toBeNull();
});
