// P17: reclamos con monto del servidor, aprobación automática, saldo, reposición y devolución manual.
import { expect, test } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ensureBags } from "../src/lib/bags";
import { claimable, fileClaim, recordRefund, resolveClaim } from "../src/lib/claims";
import * as data from "../src/lib/data";
import { db } from "../src/lib/db";
import { deliverBag, loadBag } from "../src/lib/delivery";
import { deliveryDates } from "../src/lib/logic";
import { SHARED_ADMIN as ADMIN, SYSTEM, transition, type Actor } from "../src/lib/orders";
import { closeBag, resolveItem, startBag, stationItems } from "../src/lib/packing";
import { confirmManualPayment } from "../src/lib/payments";

if (!process.env.DB_PATH?.includes("verdu-")) {
  process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "verdu-claim-")), "c.db");
}
process.env.REVIEW_EVERY = "0";
const NOW = new Date("2032-05-03T15:00:00Z");
const DATE = deliveryDates(NOW, 1)[0];
const ARM: Actor = { kind: "staff", id: "staff:arm", role: "armador" };
const REP: Actor = { kind: "staff", id: "staff:rep", role: "repartidor" };
let n = Math.floor(Math.random() * 5000);
const prod = (slug: string) => data.listProducts().find((p) => p.slug === slug)!;

/** Pedido entregado de verdad: pagado, armado por bolsas, cargado y entregado por scans. */
function delivered(items: [string, number][], opts: { phone?: string; missing?: string } = {}) {
  const phone = opts.phone ?? `11 6800 ${String(++n).padStart(4, "0")}`;
  const r = data.createOrder(
    { name: "Reclamo Test", phone, address: "Gorriti 4500", zone: "Palermo", deliveryDate: DATE, window: "15 a 17 h",
      payment: "transferencia", notes: "", items: items.map(([s, q]) => ({ productId: prod(s).id, qty: q })) },
    NOW,
  );
  if (!r.ok) throw new Error(r.error);
  const id = data.getOrderByNumber(r.number)!;
  const total = (db().prepare("SELECT total FROM orders WHERE id = ?").get(id) as { total: number }).total;
  confirmManualPayment(id, total, `RCL-${id}`, ADMIN, NOW);
  transition(id, "confirmado", SYSTEM, { now: NOW });
  const bags = ensureBags(id, SYSTEM);
  for (const b of bags) {
    startBag(b.id, ARM);
    for (const i of stationItems(b.id))
      resolveItem(b.id, i.item_id, i.name === opts.missing ? { kind: "falta", mode: "reintegrar" } : i.unit === "kg" ? { kind: "peso", kg: i.qty } : { kind: "ok" }, ARM);
    closeBag(b.id, ARM);
  }
  for (const b of bags) loadBag(b.code, REP, DATE);
  expect(deliverBag(bags[0].code, REP, DATE).ok).toBe(true);
  const items2 = db().prepare("SELECT id, name, price FROM order_items WHERE order_id = ?").all(id) as { id: number; name: string; price: number }[];
  const customer = (db().prepare("SELECT customer_id FROM orders WHERE id = ?").get(id) as { customer_id: number }).customer_id;
  return { id, number: r.number, token: r.token, items: items2, customer, phone };
}
const balance = (customer: number) => data.customerCredit(customer);
const later = (h: number) => new Date(Date.now() + h * 3_600_000);

test("DEV-01 permite guardar el reclamo con pedido, ítem, tipo, cantidad, motivo y estado", () => {
  const o = delivered([["palta-hass", 2]]);
  const r = fileClaim(o.number, o.token, { itemId: o.items[0].id, kind: "calidad", qty: 1, reason: "estaba negra por dentro" });
  expect(r.ok).toBe(true);
  const row = db().prepare("SELECT order_id, item_id, kind, qty, reason, status, customer_id FROM claims WHERE code = ?").get(r.ok ? r.code : "") as Record<string, unknown>;
  expect(row).toMatchObject({ order_id: o.id, item_id: o.items[0].id, kind: "calidad", qty: 1, customer_id: o.customer });
});

test("DEV-01 rechaza reclamar un pedido que no se entregó", () => {
  const r = data.createOrder(
    { name: "Sin entregar", phone: `11 6800 ${String(++n).padStart(4, "0")}`, address: "Gorriti 4500", zone: "Palermo", deliveryDate: DATE, window: "15 a 17 h",
      payment: "transferencia", notes: "", items: [{ productId: prod("papa").id, qty: 1 }] },
    NOW,
  );
  if (!r.ok) throw new Error(r.error);
  const item = (db().prepare("SELECT id FROM order_items WHERE order_id = ?").get(data.getOrderByNumber(r.number)) as { id: number }).id;
  expect(fileClaim(r.number, r.token, { itemId: item, kind: "calidad", qty: 1, reason: "no llegó nunca" })).toMatchObject({ ok: false, error: /entregado/ });
});

test("DEV-02 permite calcular el monto en el servidor: precio × cantidad, con tope en lo cobrado", () => {
  const o = delivered([["palta-hass", 3]]);
  const it = o.items[0];
  const r = fileClaim(o.number, o.token, { itemId: it.id, kind: "calidad", qty: 2, reason: "dos vinieron golpeadas" });
  expect(r).toMatchObject({ ok: true, amount: it.price * 2 });
  expect(claimable(it.id)).toMatchObject({ charged: it.price * 3, claimed: it.price * 2, remaining: it.price });
});

test("DEV-02 rechaza reclamar más de lo entregado o dos veces por más de lo cobrado, y no cuenta lo ya reintegrado", () => {
  const o = delivered([["palta-hass", 2], ["papa", 1]], { missing: "Papa" });
  const palta = o.items.find((i) => i.name.startsWith("Palta"))!;
  const papa = o.items.find((i) => i.name === "Papa")!;
  expect(fileClaim(o.number, o.token, { itemId: palta.id, kind: "calidad", qty: 3, reason: "todas feas" })).toMatchObject({ ok: false, error: /mayor que la entregada/ });
  expect(fileClaim(o.number, o.token, { itemId: palta.id, kind: "calidad", qty: 2, reason: "todas feas" }).ok).toBe(true);
  expect(fileClaim(o.number, o.token, { itemId: palta.id, kind: "calidad", qty: 1, reason: "otra vez" })).toMatchObject({ ok: false, error: /reclamado por completo/ });
  // La papa faltó en el armado y ya se reintegró: no se puede reclamar de nuevo.
  expect(claimable(papa.id).charged).toBe(0);
  expect(fileClaim(o.number, o.token, { itemId: papa.id, kind: "faltante", qty: 1, reason: "no vino la papa" }).ok).toBe(false);
});

test("DEV-03 permite reclamar con número + token dentro de las 24 h", () => {
  const o = delivered([["banana", 1]]);
  expect(fileClaim(o.number, o.token, { itemId: o.items[0].id, kind: "calidad", qty: 1, reason: "estaban pasadas" }, later(23)).ok).toBe(true);
});

test("DEV-03 rechaza fuera de las 24 h, con token ajeno o con un ítem de otro pedido", () => {
  const o = delivered([["banana", 1]]);
  const other = delivered([["banana", 1]]);
  expect(fileClaim(o.number, o.token, { itemId: o.items[0].id, kind: "calidad", qty: 1, reason: "estaban pasadas" }, later(25))).toMatchObject({ ok: false, error: /24 h/ });
  expect(fileClaim(o.number, other.token, { itemId: o.items[0].id, kind: "calidad", qty: 1, reason: "estaban pasadas" })).toMatchObject({ ok: false, error: /No encontramos/ });
  expect(fileClaim(o.number, o.token, { itemId: other.items[0].id, kind: "calidad", qty: 1, reason: "estaban pasadas" })).toMatchObject({ ok: false, error: /no es de este pedido/ });
  expect(fileClaim(o.number, o.token, { itemId: o.items[0].id, kind: "arrepentimiento", qty: 1, reason: "me arrepentí" })).toMatchObject({ ok: false });
});

test("DEV-05 permite aprobar solo un reclamo chico y acreditar el saldo en la misma operación", () => {
  const o = delivered([["banana", 1]]);
  const before = balance(o.customer);
  const r = fileClaim(o.number, o.token, { itemId: o.items[0].id, kind: "calidad", qty: 1, reason: "pasadas" });
  expect(r).toMatchObject({ ok: true, status: "aprobado" });
  expect(balance(o.customer) - before).toBe(o.items[0].price);
});

test("DEV-05 rechaza autoaprobar sobre el tope o con muchos reclamos en 30 días: queda abierto", () => {
  process.env.CLAIM_AUTO_MAX = "100";
  try {
    const o = delivered([["palta-hass", 1]]);
    expect(fileClaim(o.number, o.token, { itemId: o.items[0].id, kind: "calidad", qty: 1, reason: "fea por dentro" })).toMatchObject({ ok: true, status: "abierto" });
  } finally {
    delete process.env.CLAIM_AUTO_MAX;
  }
  const phone = `11 6899 ${String(++n).padStart(4, "0")}`;
  const statuses: string[] = [];
  for (let k = 0; k < 3; k++) {
    const o = delivered([["banana", 1]], { phone });
    const r = fileClaim(o.number, o.token, { itemId: o.items[0].id, kind: "calidad", qty: 1, reason: "pasadas otra vez" });
    statuses.push(r.ok ? r.status : "error");
  }
  expect(statuses).toEqual(["aprobado", "aprobado", "abierto"]);
});

test("DEV-06 permite al admin aprobar con saldo o con una reposición de $0 para el próximo reparto", () => {
  process.env.CLAIM_AUTO_MAX = "0";
  try {
    const a = delivered([["palta-hass", 2]]);
    const ra = fileClaim(a.number, a.token, { itemId: a.items[0].id, kind: "calidad", qty: 1, reason: "una vino fea" });
    const ca = (db().prepare("SELECT id FROM claims WHERE code = ?").get(ra.ok ? ra.code : "") as { id: number }).id;
    const before = balance(a.customer);
    expect(resolveClaim(ca, { decision: "aprobar", resolution: "saldo" }, ADMIN).ok).toBe(true);
    expect(balance(a.customer) - before).toBe(a.items[0].price);
    const b = delivered([["palta-hass", 2]]);
    const rb = fileClaim(b.number, b.token, { itemId: b.items[0].id, kind: "faltante", qty: 1, reason: "faltó una palta" });
    const cb = (db().prepare("SELECT id FROM claims WHERE code = ?").get(rb.ok ? rb.code : "") as { id: number }).id;
    const res = resolveClaim(cb, { decision: "aprobar", resolution: "reposicion" }, ADMIN);
    expect(res.ok).toBe(true);
    const rep = db().prepare("SELECT status, total, delivery_date, replacement_claim_id FROM orders WHERE number = ?").get(res.ok ? res.replacement! : "") as Record<string, unknown>;
    expect(rep).toMatchObject({ status: "pagado", total: 0, replacement_claim_id: cb });
    const repItems = db().prepare("SELECT price, qty, amount FROM order_items WHERE order_id = (SELECT id FROM orders WHERE number = ?)").all(res.ok ? res.replacement! : "");
    expect(repItems).toEqual([{ price: 0, qty: 1, amount: 0 }]);
  } finally {
    delete process.env.CLAIM_AUTO_MAX;
  }
});

test("DEV-06 rechaza resolver dos veces, sin motivo de rechazo o sin ser admin, y no duplica la reposición", () => {
  process.env.CLAIM_AUTO_MAX = "0";
  try {
    const o = delivered([["palta-hass", 2]]);
    const r = fileClaim(o.number, o.token, { itemId: o.items[0].id, kind: "calidad", qty: 1, reason: "fea por dentro" });
    const id = (db().prepare("SELECT id FROM claims WHERE code = ?").get(r.ok ? r.code : "") as { id: number }).id;
    expect(resolveClaim(id, { decision: "rechazar", note: "no" }, ADMIN)).toMatchObject({ ok: false, error: /motivo/ });
    expect(resolveClaim(id, { decision: "aprobar", resolution: "saldo" }, ARM)).toMatchObject({ ok: false, error: /admin/ });
    expect(resolveClaim(id, { decision: "aprobar", resolution: "reposicion" }, ADMIN).ok).toBe(true);
    expect(resolveClaim(id, { decision: "aprobar", resolution: "reposicion" }, ADMIN)).toMatchObject({ ok: false, error: /ya está resuelto/ });
    expect((db().prepare("SELECT COUNT(*) AS n FROM orders WHERE replacement_claim_id = ?").get(id) as { n: number }).n).toBe(1);
    expect((db().prepare("SELECT COUNT(*) AS n FROM credits WHERE op_key = ?").get(`claim:${id}`) as { n: number }).n).toBe(0);
  } finally {
    delete process.env.CLAIM_AUTO_MAX;
  }
});

test("DEV-07 permite al admin registrar la devolución por transferencia con comprobante", () => {
  process.env.CLAIM_AUTO_MAX = "0";
  try {
    const o = delivered([["palta-hass", 1]]);
    const r = fileClaim(o.number, o.token, { itemId: o.items[0].id, kind: "calidad", qty: 1, reason: "fea por dentro" });
    const id = (db().prepare("SELECT id FROM claims WHERE code = ?").get(r.ok ? r.code : "") as { id: number }).id;
    expect(recordRefund(id, { receiptRef: `trf ${id}99` }, ADMIN).ok).toBe(true);
    expect(db().prepare("SELECT amount, method FROM refunds WHERE claim_id = ?").get(id)).toEqual({ amount: o.items[0].price, method: "transferencia" });
    expect((db().prepare("SELECT status, resolution FROM claims WHERE id = ?").get(id) as Record<string, unknown>)).toEqual({ status: "resuelto", resolution: "reembolso" });
  } finally {
    delete process.env.CLAIM_AUTO_MAX;
  }
});

test("DEV-07 rechaza devolver sin ser admin, dos veces o con el mismo comprobante", () => {
  process.env.CLAIM_AUTO_MAX = "0";
  try {
    const mk = () => {
      const o = delivered([["palta-hass", 1]]);
      const r = fileClaim(o.number, o.token, { itemId: o.items[0].id, kind: "calidad", qty: 1, reason: "fea por dentro" });
      return (db().prepare("SELECT id FROM claims WHERE code = ?").get(r.ok ? r.code : "") as { id: number }).id;
    };
    const a = mk();
    const b = mk();
    const ref = `TRF-${a}-${b}`;
    expect(recordRefund(a, { receiptRef: ref }, ARM)).toMatchObject({ ok: false, error: /admin/ });
    expect(recordRefund(a, { receiptRef: "x" }, ADMIN)).toMatchObject({ ok: false, error: /comprobante/ });
    expect(recordRefund(a, { receiptRef: ref }, ADMIN).ok).toBe(true);
    expect(recordRefund(a, { receiptRef: `${ref}-2` }, ADMIN)).toMatchObject({ ok: false, error: /resuelto/ });
    expect(recordRefund(b, { receiptRef: ref }, ADMIN)).toMatchObject({ ok: false, error: /ya está registrado/ });
    expect(() => db().prepare("DELETE FROM refunds WHERE claim_id = ?").run(a)).toThrow(/no se borra/);
  } finally {
    delete process.env.CLAIM_AUTO_MAX;
  }
});
