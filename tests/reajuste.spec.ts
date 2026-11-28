// P08 v2: reajuste cobrable (REA-01..06), sin navegador.
import { expect, test } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as data from "../src/lib/data";
import { db } from "../src/lib/db";
import { deliveryDates } from "../src/lib/logic";
import { SHARED_ADMIN as ADMIN, SYSTEM, transition, type Actor } from "../src/lib/orders";
import { confirmManualPayment } from "../src/lib/payments";
import { orderCharges, payCharge, reissueCharge } from "../src/lib/reajuste";

if (!process.env.DB_PATH?.includes("verdu-")) {
  process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "verdu-rea-")), "r.db");
}
const NOW = new Date("2031-07-07T15:00:00Z");
const ARMADOR: Actor = { kind: "staff", id: "staff:arm", role: "armador" };
let n = 0;
const papa = () => data.listProducts().find((p) => p.slug === "papa")!;

/** Pedido de 2 kg de papa, pagado y confirmado, listo para pesar. */
function packed(phone = `11 6100 ${String(++n).padStart(4, "0")}`, verified = false) {
  const r = data.createOrder(
    { name: "Reajuste", phone, address: "Gorriti 4500", zone: "Palermo", deliveryDate: deliveryDates(NOW, 1)[0], window: "15 a 17 h",
      payment: "transferencia", notes: "", items: [{ productId: papa().id, qty: 2 }] },
    NOW,
  );
  if (!r.ok) throw new Error(r.error);
  const o = db().prepare("SELECT id, total, customer_id FROM orders WHERE number = ?").get(r.number) as { id: number; total: number; customer_id: number };
  if (verified) data.verifyCustomer(o.customer_id, ADMIN);
  expect(confirmManualPayment(o.id, o.total, `PAGO-${o.id}`, ADMIN, NOW).ok).toBe(true);
  expect(transition(o.id, "confirmado", SYSTEM, { now: NOW }).ok).toBe(true);
  expect(transition(o.id, "en_armado", ADMIN, { now: NOW }).ok).toBe(true);
  const item = db().prepare("SELECT id FROM order_items WHERE order_id = ?").get(o.id) as { id: number };
  return { ...o, item: item.id, phone };
}
const saldo = (customerId: number) => data.customerCredit(customerId);
const kinds = (orderId: number) => (db().prepare("SELECT kind FROM notifications WHERE order_id = ? ORDER BY id").all(orderId) as { kind: string }[]).map((x) => x.kind);

test("REA-01 permite emitir el reajuste con el tope del 10 % cuando el peso real supera lo pedido", () => {
  const o = packed();
  data.saveWeights(o.id, { [o.item]: 2.6 }, ADMIN); // +0,6 kg, pero el tope es 10 % de 2 kg
  const cap = Math.round(2 * papa().price * 0.1);
  expect(orderCharges(o.id)).toEqual([expect.objectContaining({ version: 1, amount: cap, status: "abierto" })]);
  expect(saldo(o.customer_id)).toBe(-cap);
});

test("REA-01 rechaza emitir cobro si el peso dio igual o menos", () => {
  const a = packed();
  data.saveWeights(a.id, { [a.item]: 2 }, ADMIN);
  const b = packed();
  data.saveWeights(b.id, { [b.item]: 1.8 }, ADMIN);
  expect(orderCharges(a.id)).toEqual([]);
  expect(orderCharges(b.id)).toEqual([]);
  expect(saldo(b.customer_id)).toBeGreaterThan(0);
});

test("REA-02 permite corregir los pesos: anula la versión abierta y emite otra", () => {
  const o = packed();
  data.saveWeights(o.id, { [o.item]: 2.2 }, ADMIN);
  data.saveWeights(o.id, { [o.item]: 2.1 }, ADMIN);
  const c = orderCharges(o.id);
  expect(c.map((x) => [x.version, x.status])).toEqual([[1, "anulado"], [2, "abierto"]]);
  expect(c[1].amount).toBe(Math.round(0.1 * papa().price));
  data.saveWeights(o.id, { [o.item]: 1.9 }, ADMIN); // ahora queda a favor: se anula y no hay cobro
  expect(orderCharges(o.id).map((x) => x.status)).toEqual(["anulado", "anulado"]);
});

test("REA-02 rechaza editar el monto de una versión o borrarla", () => {
  const o = packed();
  data.saveWeights(o.id, { [o.item]: 2.2 }, ADMIN);
  const c = orderCharges(o.id)[0];
  expect(() => db().prepare("UPDATE adjustment_charges SET amount = 1 WHERE id = ?").run(c.id)).toThrow(/no se edita/);
  expect(() => db().prepare("DELETE FROM adjustment_charges WHERE id = ?").run(c.id)).toThrow(/no se borra/);
  expect(() => db().prepare("INSERT INTO adjustment_charges (order_id, version, amount, status, created_at, created_by) VALUES (?,9,5,'abierto','x','x')").run(o.id)).toThrow();
});

test("REA-03 permite pagar el reajuste: el saldo vuelve a cero y el próximo pedido no lo cobra de nuevo", () => {
  const o = packed(undefined, true);
  data.saveWeights(o.id, { [o.item]: 2.2 }, ADMIN);
  const c = orderCharges(o.id)[0];
  expect(payCharge(c.id, c.amount, "rea 0001", ADMIN, NOW)).toEqual({ ok: true });
  expect(orderCharges(o.id)[0].status).toBe("pagado");
  expect(saldo(o.customer_id)).toBe(0);
  const next = data.createOrder(
    { name: "Reajuste", phone: o.phone, address: "Gorriti 4500", zone: "Palermo", deliveryDate: deliveryDates(NOW, 1)[0], window: "15 a 17 h",
      payment: "transferencia", notes: "", items: [{ productId: papa().id, qty: 2 }] },
    NOW,
  );
  if (!next.ok) throw new Error(next.error);
  expect((db().prepare("SELECT credit_applied FROM orders WHERE number = ?").get(next.number) as { credit_applied: number }).credit_applied).toBe(0);
});

test("REA-03 rechaza el pago con otro monto, sin comprobante, del armador o con un comprobante repetido", () => {
  const o = packed();
  data.saveWeights(o.id, { [o.item]: 2.2 }, ADMIN);
  const c = orderCharges(o.id)[0];
  expect(payCharge(c.id, c.amount - 1, "MAL-0001", ADMIN, NOW)).toMatchObject({ ok: false, error: /monto/ });
  expect(payCharge(c.id, c.amount, "", ADMIN, NOW)).toMatchObject({ ok: false, error: /operación/ });
  expect(payCharge(c.id, c.amount, "ARM-0001", ARMADOR, NOW)).toMatchObject({ ok: false, error: /permiso/ });
  const other = packed();
  data.saveWeights(other.id, { [other.item]: 2.2 }, ADMIN);
  expect(payCharge(orderCharges(other.id)[0].id, c.amount, "DUP-REA-1", ADMIN, NOW).ok).toBe(true);
  expect(payCharge(c.id, c.amount, "dup rea 1", ADMIN, NOW)).toMatchObject({ ok: false, error: /ya se usó/ });
  expect(payCharge(c.id, c.amount, "OK-REA-2", ADMIN, NOW).ok).toBe(true);
  expect(payCharge(c.id, c.amount, "OK-REA-3", ADMIN, NOW)).toMatchObject({ ok: false, error: /ya está pagado/ });
  expect((db().prepare("SELECT COUNT(*) AS n FROM credits WHERE order_id = ? AND reason = 'pago de reajuste'").get(o.id) as { n: number }).n).toBe(1);
});

test("REA-04 permite que la deuda se cobre dentro del próximo pedido y la obligación queda absorbida", () => {
  const o = packed(undefined, true);
  data.saveWeights(o.id, { [o.item]: 2.2 }, ADMIN);
  const debt = orderCharges(o.id)[0].amount;
  const next = data.createOrder(
    { name: "Reajuste", phone: o.phone, address: "Gorriti 4500", zone: "Palermo", deliveryDate: deliveryDates(NOW, 1)[0], window: "15 a 17 h",
      payment: "transferencia", notes: "", items: [{ productId: papa().id, qty: 2 }] },
    NOW,
  );
  if (!next.ok) throw new Error(next.error);
  expect((db().prepare("SELECT credit_applied FROM orders WHERE number = ?").get(next.number) as { credit_applied: number }).credit_applied).toBe(-debt);
  expect(orderCharges(o.id)[0].status).toBe("absorbido");
});

test("REA-04 rechaza liquidar dos veces: pagado el reajuste, el próximo pedido no cobra deuda; absorbida, no se paga", () => {
  const o = packed(undefined, true);
  data.saveWeights(o.id, { [o.item]: 2.2 }, ADMIN);
  const c = orderCharges(o.id)[0];
  data.createOrder(
    { name: "Reajuste", phone: o.phone, address: "Gorriti 4500", zone: "Palermo", deliveryDate: deliveryDates(NOW, 1)[0], window: "15 a 17 h",
      payment: "transferencia", notes: "", items: [{ productId: papa().id, qty: 2 }] },
    NOW,
  );
  expect(payCharge(c.id, c.amount, "TARDE-REA", ADMIN, NOW)).toMatchObject({ ok: false, error: /otro pedido.*Conciliá/ });
  expect(saldo(o.customer_id)).toBe(0);
});

test("REA-05 rechaza el pago de una versión anulada y pide conciliación", () => {
  const o = packed();
  data.saveWeights(o.id, { [o.item]: 2.2 }, ADMIN);
  const v1 = orderCharges(o.id)[0];
  data.saveWeights(o.id, { [o.item]: 2.1 }, ADMIN);
  expect(payCharge(v1.id, v1.amount, "VIEJA-01", ADMIN, NOW)).toMatchObject({ ok: false, error: /anuló.*Conciliá/ });
  expect(orderCharges(o.id)[1].status).toBe("abierto");
});

test("REA-05 permite reemitir sin duplicar si no cambió nada y nunca borra un pago acreditado", () => {
  const o = packed();
  data.saveWeights(o.id, { [o.item]: 2.2 }, ADMIN);
  const c = orderCharges(o.id)[0];
  expect(reissueCharge(o.id, ADMIN)?.id).toBe(c.id);
  expect(payCharge(c.id, c.amount, "ACRED-01", ADMIN, NOW).ok).toBe(true);
  expect(reissueCharge(o.id, ADMIN)).toBeNull();
  expect(() => db().prepare("DELETE FROM payments WHERE provider_payment_id = 'reajuste:ACRED01'").run()).toThrow(/solo agregar/);
  expect(() => db().prepare("UPDATE adjustment_charges SET status = 'abierto' WHERE id = ?").run(c.id)).toThrow(/solo se cierra/);
});

test("REA-06 permite avisar el reajuste y el pago acreditado, cada uno una sola vez", () => {
  const o = packed();
  data.saveWeights(o.id, { [o.item]: 2.2 }, ADMIN);
  const c = orderCharges(o.id)[0];
  payCharge(c.id, c.amount, "AVISO-REA", ADMIN, NOW);
  payCharge(c.id, c.amount, "AVISO-REA2", ADMIN, NOW);
  const k = kinds(o.id);
  expect(k.filter((x) => x === "reajuste")).toHaveLength(1);
  expect(k.filter((x) => x === "reajuste_pagado")).toHaveLength(1);
  const body = (db().prepare("SELECT body FROM notifications WHERE order_id = ? AND kind = 'reajuste'").get(o.id) as { body: string }).body;
  expect(body).toContain("tope del 10 %");
});

test("REA-06 rechaza avisar un reajuste cuando no hay nada que cobrar", () => {
  const o = packed();
  data.saveWeights(o.id, { [o.item]: 1.9 }, ADMIN);
  expect(kinds(o.id)).not.toContain("reajuste");
});
