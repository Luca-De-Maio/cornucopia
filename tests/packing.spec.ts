// P12: estación de armado por bolsa (sin navegador).
import { expect, test } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { bagsOf, ensureBags, removeBag } from "../src/lib/bags";
import * as data from "../src/lib/data";
import { db } from "../src/lib/db";
import { deliveryDates } from "../src/lib/logic";
import { SHARED_ADMIN as ADMIN, orderEvents, SYSTEM, transition, type Actor } from "../src/lib/orders";
import { closeBag, resolveItem, reviewBag, startBag, stationItems } from "../src/lib/packing";
import { confirmManualPayment } from "../src/lib/payments";

if (!process.env.DB_PATH?.includes("verdu-")) {
  process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "verdu-pack-")), "k.db");
}
process.env.REVIEW_EVERY = "0"; // el muestreo se prueba aparte
const NOW = new Date("2031-10-06T15:00:00Z");
const DATE = deliveryDates(NOW, 1)[0];
const ARM: Actor = { kind: "staff", id: "staff:arm1", role: "armador" };
const ARM2: Actor = { kind: "staff", id: "staff:arm2", role: "armador" };
const REP: Actor = { kind: "staff", id: "staff:rep", role: "repartidor" };
let n = Math.floor(Math.random() * 5000);
const prod = (slug: string) => data.listProducts().find((p) => p.slug === slug)!;

function confirmed(items: [string, number][], substitution = "reintegrar") {
  const r = data.createOrder(
    { name: "Estación", phone: `11 6400 ${String(++n).padStart(4, "0")}`, address: "Gorriti 4500", zone: "Palermo", deliveryDate: DATE, window: "15 a 17 h",
      payment: "transferencia", notes: "", substitution, items: items.map(([s, q]) => ({ productId: prod(s).id, qty: q })) },
    NOW,
  );
  if (!r.ok) throw new Error(r.error);
  const id = data.getOrderByNumber(r.number)!;
  const o = db().prepare("SELECT total, customer_id FROM orders WHERE id = ?").get(id) as { total: number; customer_id: number };
  expect(confirmManualPayment(id, o.total, `EST-${id}`, ADMIN, NOW).ok).toBe(true);
  expect(transition(id, "confirmado", SYSTEM, { now: NOW }).ok).toBe(true);
  return { id, customer: o.customer_id, bags: ensureBags(id, SYSTEM) };
}
const status = (id: number) => (db().prepare("SELECT status FROM orders WHERE id = ?").get(id) as { status: string }).status;
function packAll(bagId: number, actor: Actor, override: Record<string, number> = {}) {
  for (const it of stationItems(bagId).filter((i) => i.state === "pendiente")) {
    const r = it.unit === "kg" ? resolveItem(bagId, it.item_id, { kind: "peso", kg: override[it.name] ?? it.qty }, actor) : resolveItem(bagId, it.item_id, { kind: "ok" }, actor);
    expect(r.ok, it.name).toBe(true);
  }
}

test("FO-§4.2 permite armar bolsa por bolsa: al cerrar la última, el pedido queda armado con su ajuste, una vez", () => {
  const o = confirmed([["papa", 9], ["cebolla", 6], ["lechuga", 1]]);
  expect(o.bags.length).toBeGreaterThanOrEqual(3);
  for (const [i, b] of o.bags.entries()) {
    expect(startBag(b.id, ARM).ok).toBe(true);
    if (i === 0) expect(status(o.id)).toBe("en_armado");
    packAll(b.id, ARM, { Papa: 4 }); // en una de las partes de la papa faltó peso
    expect(closeBag(b.id, ARM).ok).toBe(true);
    expect(status(o.id)).toBe(i === o.bags.length - 1 ? "armado" : "en_armado");
  }
  const adj = db().prepare("SELECT amount FROM credits WHERE order_id = ? AND reason LIKE 'ajuste de peso%'").all(o.id) as { amount: number }[];
  expect(adj).toHaveLength(1);
  expect(orderEvents(o.id).at(-1)).toMatchObject({ to_status: "armado", actor_kind: "sistema" });
  expect(closeBag(o.bags[0].id, ARM)).toMatchObject({ ok: false, error: /cerrada/ });
});

test("FO-§4.2 rechaza cerrar con pendientes, armar sin escanear, pesos inválidos o el repartidor", () => {
  const o = confirmed([["papa", 2], ["morron-rojo", 2]]);
  const b = o.bags[0];
  const [first] = stationItems(b.id);
  expect(resolveItem(b.id, first.item_id, { kind: "peso", kg: 2 }, ARM)).toMatchObject({ ok: false, error: /Escaneá/ });
  expect(startBag(b.id, REP)).toMatchObject({ ok: false, error: /permiso/ });
  expect(startBag(b.id, ARM).ok).toBe(true);
  expect(closeBag(b.id, ARM)).toMatchObject({ ok: false, error: /Faltan 2/ });
  const papa = stationItems(b.id).find((i) => i.unit === "kg")!;
  const morron = stationItems(b.id).find((i) => i.unit !== "kg")!;
  for (const kg of [0, -1, Number.NaN, 99]) expect(resolveItem(b.id, papa.item_id, { kind: "peso", kg }, ARM)).toMatchObject({ ok: false, error: /inválido/ });
  expect(resolveItem(b.id, morron.item_id, { kind: "peso", kg: 1 }, ARM)).toMatchObject({ ok: false, error: /unidad/ });
  expect(resolveItem(b.id, papa.item_id, { kind: "ok" }, ARM)).toMatchObject({ ok: false, error: /pesa/ });
  expect(resolveItem(b.id, papa.item_id, { kind: "peso", kg: 2.05 }, ARM).ok).toBe(true);
  expect(resolveItem(b.id, papa.item_id, { kind: "peso", kg: 2 }, ARM)).toMatchObject({ ok: false, error: /resuelto/ });
});

test("FO-§6.12 rechaza resolver un ítem que no es de esa bolsa", () => {
  const a = confirmed([["papa", 1]]);
  const b = confirmed([["cebolla", 1]]);
  expect(startBag(a.bags[0].id, ARM).ok).toBe(true);
  const foreign = stationItems(b.bags[0].id)[0];
  expect(resolveItem(a.bags[0].id, foreign.item_id, { kind: "peso", kg: 1 }, ARM)).toMatchObject({ ok: false, error: /no es de esta bolsa/ });
  expect(resolveItem(999999, foreign.item_id, { kind: "peso", kg: 1 }, ARM)).toMatchObject({ ok: false });
});

test("FO-§6.12 permite resolver solo con ids que la base confirma, y la bolsa cerrada no se borra", () => {
  const a = confirmed([["papa", 1]]);
  const bag = a.bags[0];
  expect(startBag(bag.id, ARM).ok).toBe(true);
  packAll(bag.id, ARM);
  expect(closeBag(bag.id, ARM).ok).toBe(true);
  expect(removeBag(bag.id, ADMIN)).toMatchObject({ ok: false, error: /cerrada/ });
  expect(() => db().prepare("DELETE FROM bags WHERE id = ?").run(bag.id)).toThrow(/no se borra/);
  expect(() => db().prepare("UPDATE bags SET status = 'abierta' WHERE id = ?").run(bag.id)).toThrow(/no se reabre/);
});

test("FO-§6.3 permite reintegrar un faltante al saldo una sola vez, sin sumar ajuste de peso por él", () => {
  const o = confirmed([["papa", 2], ["cebolla", 1]]);
  const b = o.bags[0];
  startBag(b.id, ARM);
  const cebolla = stationItems(b.id).find((i) => i.name === "Cebolla")!;
  expect(resolveItem(b.id, cebolla.item_id, { kind: "falta", mode: "reintegrar" }, ARM).ok).toBe(true);
  expect(resolveItem(b.id, cebolla.item_id, { kind: "falta", mode: "reintegrar" }, ARM).ok).toBe(false);
  packAll(b.id, ARM);
  expect(closeBag(b.id, ARM).ok).toBe(true);
  const rows = db().prepare("SELECT amount, reason FROM credits WHERE order_id = ? ORDER BY id").all(o.id) as { amount: number; reason: string }[];
  expect(rows.filter((r) => r.reason.startsWith("faltante"))).toEqual([{ amount: prod("cebolla").price, reason: "faltante: Cebolla" }]);
  expect(rows.some((r) => r.reason.startsWith("ajuste de peso"))).toBe(false);
});

test("FO-§6.3 rechaza reintegrar dos veces aunque se reintente la operación", () => {
  const o = confirmed([["cebolla", 1]]);
  const b = o.bags[0];
  startBag(b.id, ARM);
  const it = stationItems(b.id)[0];
  db().prepare("INSERT INTO credits (customer_id, order_id, amount, reason, actor_kind, actor_id, op_key) VALUES (?,?,?,?,?,?,?)").run(o.customer, o.id, 1, "faltante: test", "staff", "x", `falta:${b.id}:${it.item_id}`);
  expect(resolveItem(b.id, it.item_id, { kind: "falta", mode: "reintegrar" }, ARM).ok).toBe(true);
  expect((db().prepare("SELECT COUNT(*) AS n FROM credits WHERE op_key = ?").get(`falta:${b.id}:${it.item_id}`) as { n: number }).n).toBe(1);
});

test("SUG-02 permite reemplazar solo si el cliente lo aceptó, y guarda lo que eligió el armador", () => {
  const o = confirmed([["papa", 1], ["morron-rojo", 1]], "reemplazar");
  const b = o.bags[0];
  startBag(b.id, ARM);
  const morron = stationItems(b.id).find((i) => i.unit !== "kg")!;
  expect(resolveItem(b.id, morron.item_id, { kind: "falta", mode: "reemplazar", productId: prod("zapallito").id }, ARM).ok).toBe(true);
  const s = db().prepare("SELECT accepted_json, accepted_by FROM suggestions WHERE kind = 'reemplazo' AND entity_id = ?").get(`${b.id}:${morron.item_id}`) as { accepted_json: string; accepted_by: string };
  expect(JSON.parse(s.accepted_json).reemplazo).toMatch(/Zapallito/);
  expect(s.accepted_by).toBe(ARM.id);
});

test("SUG-02 rechaza reemplazar cuando el cliente eligió que se devuelva la plata", () => {
  const o = confirmed([["morron-rojo", 1]], "reintegrar");
  const b = o.bags[0];
  startBag(b.id, ARM);
  const it = stationItems(b.id)[0];
  expect(resolveItem(b.id, it.item_id, { kind: "falta", mode: "reemplazar", productId: prod("zapallito").id }, ARM)).toMatchObject({ ok: false, error: /no reemplacemos/ });
});

test("ARM-03 permite que otra persona controle la bolsa del muestreo y después se cierra", () => {
  process.env.REVIEW_EVERY = "1";
  try {
    const o = confirmed([["papa", 1]]);
    const b = o.bags[0];
    startBag(b.id, ARM);
    packAll(b.id, ARM);
    expect(closeBag(b.id, ARM)).toMatchObject({ ok: false, error: /controlar otra persona/ });
    expect(reviewBag(b.id, ARM2).ok).toBe(true);
    expect(closeBag(b.id, ARM).ok).toBe(true);
    expect((db().prepare("SELECT reviewed_by FROM bags WHERE id = ?").get(b.id) as { reviewed_by: string }).reviewed_by).toBe(ARM2.id);
  } finally {
    process.env.REVIEW_EVERY = "0";
  }
});

test("ARM-03 rechaza el autocontrol: quien armó no controla su propia bolsa", () => {
  process.env.REVIEW_EVERY = "1";
  try {
    const o = confirmed([["papa", 1]]);
    const b = o.bags[0];
    startBag(b.id, ARM);
    expect(reviewBag(b.id, ARM)).toMatchObject({ ok: false, error: /otra persona/ });
  } finally {
    process.env.REVIEW_EVERY = "0";
  }
});

test("ARM-01 permite el modo por pedido: cada bolsa del pedido se arma por separado y la familia junta", () => {
  const parent = confirmed([["papa", 1]]);
  expect(bagsOf(parent.id)).toHaveLength(1);
  expect(startBag(parent.bags[0].id, ARM).ok).toBe(true);
  expect(stationItems(parent.bags[0].id).map((i) => i.name)).toEqual(["Papa"]);
});

test("ARM-01 rechaza armar un pedido sin confirmar", () => {
  const r = data.createOrder(
    { name: "Sin cierre", phone: `11 6400 ${String(++n).padStart(4, "0")}`, address: "Gorriti 4500", zone: "Palermo", deliveryDate: DATE, window: "15 a 17 h",
      payment: "transferencia", notes: "", items: [{ productId: prod("papa").id, qty: 1 }] },
    NOW,
  );
  if (!r.ok) throw new Error(r.error);
  const id = data.getOrderByNumber(r.number)!;
  expect(ensureBags(id, SYSTEM)).toEqual([]);
  expect(() => data.saveWeights(id, {}, ADMIN)).toThrow(/estación/);
});

test("ARM-04 permite al armador ver solo ítems y cantidades de la bolsa", () => {
  const o = confirmed([["papa", 1], ["morron-rojo", 1]]);
  const items = stationItems(o.bags[0].id);
  for (const i of items) expect(Object.keys(i).sort()).toEqual(["item_id", "name", "note", "qty", "real_kg", "state", "unit"]);
});

test("ARM-04 rechaza exponer precio o teléfono en lo que lee la estación", () => {
  const o = confirmed([["papa", 1]]);
  const dump = JSON.stringify(stationItems(o.bags[0].id));
  const phone = (db().prepare("SELECT c.phone FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = ?").get(o.id) as { phone: string }).phone;
  expect(dump).not.toContain(phone);
  expect(dump).not.toMatch(/price|total|phone/);
});
