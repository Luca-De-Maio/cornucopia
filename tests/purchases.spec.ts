// P13: compra aceptada, recepción, faltantes y mediciones (sin navegador).
import { expect, test } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ensureBags } from "../src/lib/bags";
import * as data from "../src/lib/data";
import { db } from "../src/lib/db";
import { deliveryDates } from "../src/lib/logic";
import { SHARED_ADMIN as ADMIN, SYSTEM, transition, type Actor } from "../src/lib/orders";
import { confirmManualPayment } from "../src/lib/payments";
import { acceptPurchase, dayPurchases, measuredCount, receivePurchase, recordMeasurement, shortages } from "../src/lib/purchases";

if (!process.env.DB_PATH?.includes("verdu-")) {
  process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "verdu-buy-")), "p.db");
}
const ARM: Actor = { kind: "staff", id: "staff:arm", role: "armador" };
let n = Math.floor(Math.random() * 5000);
const prod = (slug: string) => data.listProducts().find((p) => p.slug === slug)!;

/** Cada test usa su propia fecha lejana para que la lista del día sea solo suya. */
function dayWith(base: string, orders: { items: [string, number][]; pay: boolean }[]) {
  const now = new Date(base);
  const date = deliveryDates(now, 1)[0];
  for (const o of orders) {
    const r = data.createOrder(
      { name: "Compra Test", phone: `11 6500 ${String(++n).padStart(4, "0")}`, address: "Gorriti 4500", zone: "Palermo", deliveryDate: date, window: "15 a 17 h",
        payment: "transferencia", notes: "", items: o.items.map(([s, q]) => ({ productId: prod(s).id, qty: q })) },
      now,
    );
    if (!r.ok) throw new Error(r.error);
    const id = data.getOrderByNumber(r.number)!;
    if (o.pay) {
      const total = (db().prepare("SELECT total FROM orders WHERE id = ?").get(id) as { total: number }).total;
      expect(confirmManualPayment(id, total, `COMPRA-${id}`, ADMIN, now).ok).toBe(true);
      expect(transition(id, "confirmado", SYSTEM, { now }).ok).toBe(true);
    }
  }
  return date;
}

test("FO-§4.1 permite aceptar bultos corregidos y cargar lo recibido con costo y descarte", () => {
  const date = dayWith("2032-01-05T15:00:00Z", [{ items: [["papa", 3], ["cebolla", 2]], pay: true }]);
  const papa = prod("papa");
  const row = dayPurchases(date).find((r) => r.product_id === papa.id)!;
  expect(row).toMatchObject({ ordered_qty: 3, suggested_bultos: 1, accepted_bultos: null, received_qty: null });
  expect(acceptPurchase(date, { [papa.id]: 2 }, ADMIN).ok).toBe(true);
  expect(receivePurchase(date, papa.id, { receivedQty: 36, costTotal: 21000, discardQty: 1.5 }, ADMIN).ok).toBe(true);
  const after = dayPurchases(date).find((r) => r.product_id === papa.id)!;
  expect(after).toMatchObject({ accepted_bultos: 2, received_qty: 36, cost_total: 21000, discard_qty: 1.5, balance: 31.5 });
  const sug = db().prepare("SELECT suggested_json, accepted_json, accepted_by FROM suggestions WHERE kind = 'compra' AND entity_id = ?").get(`${date}:${papa.id}`) as { suggested_json: string; accepted_json: string; accepted_by: string };
  expect(JSON.parse(sug.suggested_json).bultos).toBe(1);
  expect(JSON.parse(sug.accepted_json).bultos).toBe(2);
  // Ya recibido: no se cambia lo aceptado.
  expect(acceptPurchase(date, { [papa.id]: 3 }, ADMIN)).toMatchObject({ ok: false, error: /ya se recibió/ });
});

test("FO-§4.1 rechaza comprar lo impago, al armador y productos que no son del día", () => {
  const date = dayWith("2032-01-12T15:00:00Z", [
    { items: [["papa", 2]], pay: true },
    { items: [["frutilla", 1]], pay: false },
  ]);
  expect(dayPurchases(date).map((r) => r.name)).not.toContain(prod("frutilla").name);
  expect(acceptPurchase(date, { [prod("frutilla").id]: 1 }, ADMIN)).toMatchObject({ ok: false, error: /no está en la compra/ });
  expect(acceptPurchase(date, { [prod("papa").id]: 1 }, ARM)).toMatchObject({ ok: false, error: /admin/ });
  expect(acceptPurchase(date, { [prod("papa").id]: -1 }, ADMIN)).toMatchObject({ ok: false, error: /inválidos/ });
  expect(receivePurchase(date, prod("papa").id, { receivedQty: 18, costTotal: 1, discardQty: 0 }, ADMIN)).toMatchObject({ ok: false, error: /Primero aceptá/ });
});

test("FO-§4.1 permite ver el faltante cuando lo recibido no alcanza", () => {
  const date = dayWith("2032-01-19T15:00:00Z", [{ items: [["cebolla", 4]], pay: true }]);
  const c = prod("cebolla");
  acceptPurchase(date, { [c.id]: 1 }, ADMIN);
  expect(receivePurchase(date, c.id, { receivedQty: 3.5, costTotal: 5000, discardQty: 0.5 }, ADMIN).ok).toBe(true);
  expect(shortages(date)).toEqual([{ product_id: c.id, name: c.name, unit: c.unit, missing: 1 }]);
});

test("FO-§4.1 rechaza un sobrante imposible: descarte mayor que lo recibido, negativos o tipeos de más", () => {
  const date = dayWith("2032-01-26T15:00:00Z", [{ items: [["papa", 2]], pay: true }]);
  const p = prod("papa");
  acceptPurchase(date, { [p.id]: 1 }, ADMIN);
  for (const bad of [
    { receivedQty: 5, costTotal: 100, discardQty: 6 },
    { receivedQty: -1, costTotal: 100, discardQty: 0 },
    { receivedQty: 18, costTotal: -5, discardQty: 0 },
    { receivedQty: 18, costTotal: 10.5, discardQty: 0 },
    { receivedQty: 180, costTotal: 100, discardQty: 0 },
    { receivedQty: Number.NaN, costTotal: 100, discardQty: 0 },
  ])
    expect(receivePurchase(date, p.id, bad, ADMIN).ok, JSON.stringify(bad)).toBe(false);
  expect(receivePurchase(date, p.id, { receivedQty: 18, costTotal: 1, discardQty: 0 }, ARM)).toMatchObject({ ok: false, error: /admin/ });
});

test("FO-§7.1 permite cargar una medición: crea versión nueva y las sugerencias viejas guardan la que usaron", () => {
  const date = dayWith("2032-02-02T15:00:00Z", [{ items: [["lechuga", 1], ["papa", 1]], pay: true }]);
  void date;
  const id = data.getOrderByNumber((db().prepare("SELECT number FROM orders ORDER BY id DESC LIMIT 1").get() as { number: string }).number)!;
  ensureBags(id, SYSTEM);
  const before = db().prepare("SELECT suggested_json, inputs_json FROM suggestions WHERE kind = 'bolsas' AND entity_id = ?").get(String(id)) as { suggested_json: string; inputs_json: string };
  const lechuga = prod("lechuga");
  const v0 = (db().prepare("SELECT shape_version FROM products WHERE id = ?").get(lechuga.id) as { shape_version: number }).shape_version;
  expect(JSON.parse(before.inputs_json)).toContain(`lechuga@${v0}`);
  const r = recordMeasurement(lechuga.id, { kg: 0.9, liters: 10 }, ADMIN);
  expect(r).toEqual({ ok: true, version: v0 + 1 });
  expect((db().prepare("SELECT liters_per_kg FROM products WHERE id = ?").get(lechuga.id) as { liters_per_kg: number }).liters_per_kg).toBe(11.11);
  const after = db().prepare("SELECT suggested_json, inputs_json FROM suggestions WHERE kind = 'bolsas' AND entity_id = ?").get(String(id));
  expect(after).toEqual(before);
  expect(measuredCount()).toBeGreaterThanOrEqual(1);
});

test("FO-§7.1 rechaza mediciones absurdas, del armador, o editar el historial", () => {
  const p = prod("papa");
  expect(recordMeasurement(p.id, { kg: 0, liters: 10 }, ADMIN).ok).toBe(false);
  expect(recordMeasurement(p.id, { kg: 10, liters: 0.1 }, ADMIN)).toMatchObject({ ok: false, error: /fuera de rango/ });
  expect(recordMeasurement(p.id, { kg: 6, liters: 10 }, ARM)).toMatchObject({ ok: false, error: /admin/ });
  expect(recordMeasurement(999999, { kg: 6, liters: 10 }, ADMIN)).toMatchObject({ ok: false, error: /no existe/ });
  const ok = recordMeasurement(p.id, { kg: 6.5, liters: 10 }, ADMIN);
  expect(ok.ok).toBe(true);
  expect(() => db().prepare("UPDATE product_measurements SET kg = 1 WHERE product_id = ?").run(p.id)).toThrow(/no se edita/);
  expect(() => db().prepare("DELETE FROM product_measurements WHERE product_id = ?").run(p.id)).toThrow(/no se borra/);
});

test("SUG-02 permite registrar la compra aceptada aunque sea igual a lo sugerido", () => {
  const date = dayWith("2032-02-09T15:00:00Z", [{ items: [["zanahoria", 2]], pay: true }]);
  const z = prod("zanahoria");
  const row = dayPurchases(date).find((r) => r.product_id === z.id)!;
  expect(acceptPurchase(date, { [z.id]: row.suggested_bultos }, ADMIN).ok).toBe(true);
  const s = db().prepare("SELECT suggested_json, accepted_json FROM suggestions WHERE kind = 'compra' AND entity_id = ?").get(`${date}:${z.id}`) as { suggested_json: string; accepted_json: string };
  expect(JSON.parse(s.accepted_json).bultos).toBe(JSON.parse(s.suggested_json).bultos);
});
