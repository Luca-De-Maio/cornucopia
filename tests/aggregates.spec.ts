// P09: pedidos agregados (AGR-01..07), sin navegador.
import { expect, test } from "@playwright/test";
import { bagsOf, ensureBags } from "../src/lib/bags";
import { deliverBag, loadBag } from "../src/lib/delivery";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as data from "../src/lib/data";
import { db } from "../src/lib/db";
import { deliveryDates } from "../src/lib/logic";
import { SHARED_ADMIN as ADMIN, orderEvents, SYSTEM, transition, type Actor } from "../src/lib/orders";
import { confirmManualPayment } from "../src/lib/payments";

if (!process.env.DB_PATH?.includes("verdu-")) {
  process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "verdu-agr-")), "a.db");
}
const NOW = new Date("2031-08-04T15:00:00Z");
const DATE = deliveryDates(NOW, 1)[0];
const CLIENT: Actor = { kind: "cliente", id: "cliente:agr" };
const REPARTIDOR: Actor = { kind: "staff", id: "staff:rep", role: "repartidor" };
let n = Math.floor(Math.random() * 5000);
const prod = (slug: string) => data.listProducts().find((p) => p.slug === slug)!;
const row = (id: number) =>
  db().prepare("SELECT id, number, status, total, shipping, subtotal, address, zone, delivery_date, delivery_window, customer_id, parent_id, credit_applied FROM orders WHERE id = ?").get(id) as {
    id: number; number: string; status: string; total: number; shipping: number; subtotal: number; address: string; zone: string;
    delivery_date: string; delivery_window: string; customer_id: number; parent_id: number | null; credit_applied: number;
  };
const idOf = (num: string) => data.getOrderByNumber(num)!;

function paidParent() {
  const r = data.createOrder(
    { name: "Familia", phone: `11 6200 ${String(++n).padStart(4, "0")}`, address: "Gorriti 4500", zone: "Palermo", deliveryDate: DATE,
      window: "17 a 19 h", payment: "transferencia", notes: "", items: [{ productId: prod("papa").id, qty: 2 }] },
    NOW,
  );
  if (!r.ok) throw new Error(r.error);
  const id = idOf(r.number);
  expect(confirmManualPayment(id, row(id).total, `PAGO-${id}`, ADMIN, NOW).ok).toBe(true);
  return row(id);
}
function addOn(parentId: number, actor: Actor = CLIENT, items = [{ productId: prod("papa").id, qty: 1 }], now = NOW) {
  return data.createAddOn(parentId, items, actor, { now });
}

test("AGR-01 permite sumar productos a un pedido pagado antes del cierre", () => {
  const p = paidParent();
  expect(data.canAddOn(p.id, NOW).ok).toBe(true);
  expect(addOn(p.id).ok).toBe(true);
});

test("AGR-01 rechaza sumar a un pedido sin pagar, confirmado o después del cierre", () => {
  const r = data.createOrder(
    { name: "Impago", phone: `11 6200 ${String(++n).padStart(4, "0")}`, address: "Gorriti 4500", zone: "Palermo", deliveryDate: DATE,
      window: "17 a 19 h", payment: "transferencia", notes: "", items: [{ productId: prod("papa").id, qty: 2 }] },
    NOW,
  );
  if (!r.ok) throw new Error(r.error);
  expect(addOn(idOf(r.number))).toMatchObject({ ok: false, error: /pagado/ });
  const p = paidParent();
  const late = new Date(new Date(`${DATE}T00:00:00Z`).getTime()); // miércoles 21:00 AR = jueves 00:00 UTC
  expect(addOn(p.id, CLIENT, undefined, late)).toMatchObject({ ok: false, error: /cierre/ });
  expect(transition(p.id, "confirmado", SYSTEM, { now: NOW }).ok).toBe(true);
  expect(addOn(p.id)).toMatchObject({ ok: false, error: /pagado/ });
});

test("AGR-02 permite que el agregado herede cliente, dirección, fecha y ventana del original", () => {
  const p = paidParent();
  const r = addOn(p.id);
  if (!r.ok) throw new Error(r.error);
  const c = row(idOf(r.number));
  expect(r.number).toBe(`${p.number}-A1`);
  expect(c).toMatchObject({ parent_id: p.id, customer_id: p.customer_id, address: p.address, zone: p.zone, delivery_date: p.delivery_date, delivery_window: p.delivery_window, status: "creado" });
});

test("AGR-02 rechaza que el pedido de agregado cambie datos de entrega: no hay de dónde tomarlos", () => {
  const p = paidParent();
  // createAddOn no recibe dirección ni fecha: aunque se agreguen campos, se ignoran.
  const r = data.createAddOn(p.id, [{ productId: prod("papa").id, qty: 1, address: "Otra 123", deliveryDate: "2031-12-25" } as never], CLIENT, { now: NOW });
  if (!r.ok) throw new Error(r.error);
  expect(row(idOf(r.number))).toMatchObject({ address: p.address, delivery_date: p.delivery_date });
});

test("AGR-03 permite un agregado sin envío ni mínimo, con precio de la base y que se paga aparte", () => {
  const p = paidParent();
  const r = addOn(p.id, CLIENT, [{ productId: prod("papa").id, qty: 0.5, price: 1 } as never]);
  if (!r.ok) throw new Error(r.error);
  const c = row(idOf(r.number));
  expect(c.shipping).toBe(0);
  expect(c.total).toBe(Math.round(prod("papa").price * 0.5));
  expect(c.credit_applied).toBe(0);
  expect(confirmManualPayment(c.id, c.total, `AGRE-${c.id}`, ADMIN, NOW).ok).toBe(true);
  expect(row(p.id).status).toBe("pagado");
});

test("AGR-03 rechaza cantidades inválidas, productos inexistentes o un agregado vacío", () => {
  const p = paidParent();
  expect(addOn(p.id, CLIENT, [])).toMatchObject({ ok: false });
  expect(addOn(p.id, CLIENT, [{ productId: 999999, qty: 1 }])).toMatchObject({ ok: false });
  expect(addOn(p.id, CLIENT, [{ productId: prod("papa").id, qty: -2 }])).toMatchObject({ ok: false });
});

test("AGR-04 permite hasta tres agregados", () => {
  const p = paidParent();
  for (let i = 1; i <= 3; i++) expect(addOn(p.id)).toMatchObject({ ok: true, number: `${p.number}-A${i}` });
});

test("AGR-04 rechaza el cuarto agregado y el agregado de un agregado", () => {
  const p = paidParent();
  const first = addOn(p.id);
  for (let i = 0; i < 2; i++) addOn(p.id);
  expect(addOn(p.id)).toMatchObject({ ok: false, error: /3 agregados/ });
  if (!first.ok) throw new Error("agregado");
  const child = idOf(first.number);
  expect(confirmManualPayment(child, row(child).total, `NIETO-${child}`, ADMIN, NOW).ok).toBe(true);
  expect(addOn(child)).toMatchObject({ ok: false, error: /original/ });
});

test("AGR-05 permite tratar padre e hijos pagados como un solo pedido en la calle", () => {
  const p = paidParent();
  const r = addOn(p.id);
  if (!r.ok) throw new Error(r.error);
  const kid = idOf(r.number);
  expect(confirmManualPayment(kid, row(kid).total, `FAMI-${kid}`, ADMIN, NOW).ok).toBe(true);
  for (const id of [p.id, kid]) expect(transition(id, "confirmado", SYSTEM, { now: NOW }).ok).toBe(true);
  // La lista de compra suma los dos, una vez cada uno.
  const papaRows = data.itemsForDate(DATE).filter((i) => [p.id, kid].includes(i.order_id));
  expect(papaRows.map((i) => i.qty).sort()).toEqual([1, 2]);
  expect(transition(p.id, "en_armado", ADMIN, { now: NOW }).ok).toBe(true);
  expect(transition(p.id, "armado", SYSTEM, { now: NOW }).ok).toBe(true);
  expect(transition(p.id, "en_reparto", ADMIN, { now: NOW })).toMatchObject({ ok: false, error: /agregado/ });
  expect(transition(kid, "en_armado", ADMIN, { now: NOW }).ok).toBe(true);
  expect(transition(kid, "armado", SYSTEM, { now: NOW }).ok).toBe(true);
  // El repartidor carga todas las bolsas de la familia (padre + agregado) y entrega con un scan.
  ensureBags(p.id, SYSTEM);
  const fam = bagsOf(p.id);
  expect(fam.length).toBeGreaterThanOrEqual(1);
  for (const b of fam) expect(loadBag(b.code, REPARTIDOR, DATE).ok).toBe(true);
  expect(row(p.id).status).toBe("en_reparto");
  expect(row(kid).status).toBe("en_reparto");
  expect(deliverBag(fam[0].code, REPARTIDOR, DATE).ok).toBe(true);
  expect(row(kid).status).toBe("entregado");
  expect(orderEvents(kid).at(-1)?.actor_id).toBe(`familia:${p.number}:${REPARTIDOR.id}`);
});

test("AGR-05 rechaza que un agregado salga o se entregue por su cuenta, y deja afuera al hijo impago", () => {
  const p = paidParent();
  const r = addOn(p.id);
  if (!r.ok) throw new Error(r.error);
  const kid = idOf(r.number);
  // Cierre: el padre pagado se confirma; el agregado impago se cancela y no entra en la compra.
  const after = new Date(new Date(`${DATE}T00:00:00Z`).getTime() + 60_000);
  data.runCutoffJob(after);
  expect(row(p.id).status).toBe("confirmado");
  expect(row(kid).status).toBe("cancelado");
  expect(data.itemsForDate(DATE).some((i) => i.order_id === kid)).toBe(false);
  const q = addOn(paidParent().id);
  if (!q.ok) throw new Error(q.error);
  const k2 = idOf(q.number);
  expect(transition(k2, "en_reparto", ADMIN, { now: NOW })).toMatchObject({ ok: false });
});

test("AGR-06 permite al admin crear un agregado y queda su usuario en el evento", () => {
  const p = paidParent();
  const staff: Actor = { kind: "staff", id: "staff:42", role: "admin" };
  const r = addOn(p.id, staff);
  if (!r.ok) throw new Error(r.error);
  expect(orderEvents(idOf(r.number))[0]).toMatchObject({ actor_kind: "staff", actor_id: "staff:42", reason: `agregado de ${p.number}` });
});

test("AGR-06 rechaza duplicar el agregado por reintento del mismo formulario", () => {
  const p = paidParent();
  const key = crypto.randomUUID();
  const items = [{ productId: prod("papa").id, qty: 1 }];
  const a = data.createAddOn(p.id, items, CLIENT, { checkoutKey: key, now: NOW });
  const b = data.createAddOn(p.id, items, CLIENT, { checkoutKey: key, now: NOW });
  expect(b).toEqual(a);
  expect(data.childOrders(p.id)).toHaveLength(1);
  expect(data.createAddOn(p.id, [{ productId: prod("papa").id, qty: 2 }], CLIENT, { checkoutKey: key, now: NOW })).toMatchObject({ ok: false });
});

test("AGR-07 permite cancelar solo el agregado antes del cierre y reintegra una vez", () => {
  const p = paidParent();
  const r = addOn(p.id);
  if (!r.ok) throw new Error(r.error);
  const kid = idOf(r.number);
  expect(confirmManualPayment(kid, row(kid).total, `CANC-${kid}`, ADMIN, NOW).ok).toBe(true);
  expect(transition(kid, "cancelado", CLIENT, { reason: "no lo quiero", now: NOW }).ok).toBe(true);
  expect(row(p.id).status).toBe("pagado");
  const refunds = db().prepare("SELECT amount FROM credits WHERE order_id = ? AND reason = 'reintegro por cancelación'").all(kid) as { amount: number }[];
  expect(refunds).toEqual([{ amount: row(kid).total }]);
  expect(transition(kid, "cancelado", CLIENT, { reason: "otra vez", now: NOW }).ok).toBe(false);
});

test("AGR-07 rechaza cancelar después del cierre; cancelar el original cancela sus agregados", () => {
  const p = paidParent();
  const r = addOn(p.id);
  if (!r.ok) throw new Error(r.error);
  const kid = idOf(r.number);
  expect(confirmManualPayment(kid, row(kid).total, `TARD-${kid}`, ADMIN, NOW).ok).toBe(true);
  const late = new Date(new Date(`${DATE}T00:00:00Z`).getTime() + 60_000);
  expect(transition(kid, "cancelado", CLIENT, { reason: "tarde", now: late })).toMatchObject({ ok: false, error: /cierre/ });
  expect(transition(p.id, "cancelado", CLIENT, { reason: "me mudo", now: NOW }).ok).toBe(true);
  expect(row(kid).status).toBe("cancelado");
  const refunds = (db().prepare("SELECT order_id, amount FROM credits WHERE order_id IN (?,?) AND reason = 'reintegro por cancelación' ORDER BY order_id").all(p.id, kid) as { order_id: number; amount: number }[]);
  expect(refunds.map((x) => x.order_id)).toEqual([p.id, kid]);
});

test("FO-§6.4 rechaza editar un pedido pagado: para sumar se usa un agregado", () => {
  const p = paidParent();
  const before = db().prepare("SELECT COUNT(*) AS n FROM order_items WHERE order_id = ?").get(p.id) as { n: number };
  expect(addOn(p.id).ok).toBe(true);
  expect((db().prepare("SELECT COUNT(*) AS n FROM order_items WHERE order_id = ?").get(p.id) as { n: number }).n).toBe(before.n);
  expect(row(p.id).total).toBe(p.total);
});
