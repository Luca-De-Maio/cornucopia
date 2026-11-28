// P10: bolsas, sugerencias y orden de recolección (sin navegador).
import { expect, test } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { acceptBags, addBag, bagByCode, bagItems, bagsOf, bagSuggestion, ensureBags, newBagCode, normalizeCode, removeBag } from "../src/lib/bags";
import * as data from "../src/lib/data";
import { db } from "../src/lib/db";
import { bagCount, deliveryDates, planBags, type BagLine } from "../src/lib/logic";
import { SHARED_ADMIN as ADMIN, SYSTEM, transition } from "../src/lib/orders";
import { confirmManualPayment } from "../src/lib/payments";

if (!process.env.DB_PATH?.includes("verdu-")) {
  process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "verdu-bags-")), "b.db");
}
const NOW = new Date("2031-09-01T15:00:00Z");
const DATE = deliveryDates(NOW, 1)[0];
let n = Math.floor(Math.random() * 5000);

const CANASTA: [string, number][] = [["papa", 1.5], ["cebolla", 1], ["zanahoria", 1], ["batata", 1], ["zapallito", 0.5], ["tomate-redondo", 1.5],
  ["lechuga", 1], ["brocoli", 1], ["morron-rojo", 1], ["banana", 1.5], ["manzana-roja", 1.5], ["naranja", 1.5], ["limon", 0.5], ["palta-hass", 2]];

function lines(items: [string, number][]): BagLine[] {
  const bySlug = new Map(data.listProducts(false).map((p) => [p.slug, p]));
  return items.map(([slug, qty], i) => {
    const p = bySlug.get(slug);
    if (!p) throw new Error(`falta ${slug}`);
    return { itemId: i + 1, qty, unit: p.unit, step: p.step, kgPerUnit: p.unit === "kg" ? 1 : p.est_kg, litersPerKg: p.liters_per_kg!, crush: p.crush!, cold: p.storage === "frio", egg: p.unit === "maple", pick: p.pick_order! };
  });
}
const count = (ls: BagLine[]) => [bagCount(ls.filter((l) => !l.cold), "ambiente"), bagCount(ls.filter((l) => l.cold), "frio")];

function confirmed(items: [string, number][]) {
  const bySlug = new Map(data.listProducts().map((p) => [p.slug, p]));
  const r = data.createOrder(
    { name: "Bolsas Test", phone: `11 6300 ${String(++n).padStart(4, "0")}`, address: "Gorriti 4500", zone: "Palermo", deliveryDate: DATE, window: "15 a 17 h",
      payment: "transferencia", notes: "", items: items.map(([s, q]) => ({ productId: bySlug.get(s)!.id, qty: q })) },
    NOW,
  );
  if (!r.ok) throw new Error(r.error);
  const id = data.getOrderByNumber(r.number)!;
  const total = (db().prepare("SELECT total FROM orders WHERE id = ?").get(id) as { total: number }).total;
  expect(confirmManualPayment(id, total, `BOLSA-${id}`, ADMIN, NOW).ok).toBe(true);
  expect(transition(id, "confirmado", SYSTEM, { now: NOW }).ok).toBe(true);
  return id;
}

test("FO-§3.2 permite reproducir los cinco casos de calc_cajas.py (cajas/frío)", () => {
  const casos: [[string, number][], number[]][] = [
    [CANASTA, [2, 1]],
    [[...CANASTA, ["huevos", 1]], [2, 1]],
    [[...CANASTA.map(([s, q]) => [s, q * 2] as [string, number]), ["huevos", 1]], [3, 1]],
    [[["lechuga", 2], ["rucula", 1], ["espinaca", 1], ["banana", 1], ["frutilla", 0.5], ["palta-hass", 3]], [1, 1]],
    [[["papa", 5], ["cebolla", 3], ["naranja", 5], ["zanahoria", 2]], [2, 0]],
  ];
  for (const [items, expected] of casos) expect(count(lines(items)), JSON.stringify(items.slice(0, 2))).toEqual(expected);
});

test("FO-§3.2 rechaza crear una bolsa para un grupo vacío", () => {
  const ls = lines([["papa", 3]]);
  expect(count(ls)).toEqual([1, 0]);
  expect(planBags(ls).map((b) => b.kind)).toEqual(["ambiente"]);
  expect(planBags([])).toEqual([]);
});

test("FO-§3.1 permite repartir sin pasar el peso máximo y sin perder cantidad, con el frío aparte", () => {
  const ls = lines([["papa", 9], ["cebolla", 6], ["lechuga", 1], ["huevos", 1], ["tomate-redondo", 2]]);
  const plan = planBags(ls);
  for (const b of plan) expect(b.kg).toBeLessThanOrEqual(b.kind === "frio" ? 8 : 12.000001);
  for (const l of ls) {
    const sum = plan.flatMap((b) => b.items).filter((i) => i.itemId === l.itemId).reduce((s, i) => s + i.qty, 0);
    expect(Math.round(sum * 1000) / 1000, `ítem ${l.itemId}`).toBe(l.qty);
  }
  const cold = plan.filter((b) => b.kind === "frio").flatMap((b) => b.items.map((i) => i.itemId));
  expect(cold.every((id) => ls.find((l) => l.itemId === id)!.cold)).toBe(true);
  // Los huevos van en la última bolsa de ambiente, sin partir.
  const amb = plan.filter((b) => b.kind === "ambiente");
  const egg = ls.find((l) => l.egg)!;
  expect(amb.at(-1)!.items.find((i) => i.itemId === egg.itemId)?.qty).toBe(1);
});

test("FO-§3.1 rechaza partir un producto por unidad: va entero a una bolsa", () => {
  const ls = lines([["papa", 11], ["huevos", 2]]);
  const plan = planBags(ls);
  const egg = ls.find((l) => l.egg)!;
  const parts = plan.flatMap((b) => b.items).filter((i) => i.itemId === egg.itemId);
  expect(parts).toHaveLength(1);
  expect(parts[0].qty).toBe(2);
});

test("FO-§3.3 permite crear las bolsas al cerrar el día, una sola vez, con su contenido", () => {
  const id = confirmed(CANASTA);
  const first = ensureBags(id, SYSTEM);
  expect(first.map((b) => `${b.letter}:${b.kind}`)).toEqual(["A:ambiente", "B:ambiente", "C:frio"]);
  expect(ensureBags(id, SYSTEM).map((b) => b.id)).toEqual(first.map((b) => b.id));
  const total = first.flatMap((b) => bagItems(b.id)).length;
  expect(total).toBeGreaterThanOrEqual(CANASTA.length);
  // El cierre del job también las crea para los confirmados de la fecha.
  const other = confirmed([["papa", 2]]);
  data.closeDay(DATE, SYSTEM);
  expect(bagsOf(other)).toHaveLength(1);
});

test("FO-§3.3 rechaza perder ítems al abrir o quitar bolsas, y suma los agregados confirmados después", () => {
  const id = confirmed([["papa", 2], ["cebolla", 1]]);
  const [a] = ensureBags(id, SYSTEM);
  const before = bagItems(a.id).map((i) => [i.item_id, i.qty]);
  const b = addBag(id, "ambiente", ADMIN);
  expect(b.letter).toBe("B");
  expect(removeBag(a.id, ADMIN).ok).toBe(true);
  const after = bagsOf(id);
  expect(after.map((x) => x.letter)).toEqual(["A"]);
  expect(bagItems(after[0].id).map((i) => [i.item_id, i.qty]).sort()).toEqual(before.sort());
  expect(removeBag(after[0].id, ADMIN)).toMatchObject({ ok: false, error: /única/ });
});

test("SUG-01 permite guardar la sugerencia de bolsas con el modelo que la calculó", () => {
  const id = confirmed(CANASTA);
  ensureBags(id, SYSTEM);
  const s = bagSuggestion(id)!;
  expect(JSON.parse(s.suggested_json)).toEqual({ ambiente: 2, frio: 1 });
  const row = db().prepare("SELECT model FROM suggestions WHERE entity_id = ?").get(String(id)) as { model: string };
  expect(row.model).toMatch(/^v0-/);
});

test("SUG-01 rechaza duplicar la sugerencia si las bolsas se piden de nuevo", () => {
  const id = confirmed([["papa", 1]]);
  ensureBags(id, SYSTEM);
  ensureBags(id, SYSTEM);
  expect((db().prepare("SELECT COUNT(*) AS n FROM suggestions WHERE entity_id = ?").get(String(id)) as { n: number }).n).toBe(1);
});

test("SUG-02 permite registrar la aceptación aunque sea igual a lo sugerido", () => {
  const id = confirmed([["papa", 1]]);
  ensureBags(id, SYSTEM);
  expect(acceptBags(id, ADMIN)).toEqual({ suggested: { ambiente: 1, frio: 0 }, accepted: { ambiente: 1, frio: 0 } });
  expect(bagSuggestion(id)?.accepted_by).toBe("admin-compartido");
});

test("SUG-02 rechaza perder la corrección del armador: lo aceptado guarda las bolsas reales", () => {
  const id = confirmed([["papa", 1]]);
  ensureBags(id, SYSTEM);
  addBag(id, "frio", ADMIN);
  expect(acceptBags(id, ADMIN)?.accepted).toEqual({ ambiente: 1, frio: 1 });
});

test("FO-§2.0 permite códigos de 6 caracteres Crockford, únicos, que se leen aunque se tipeen mal", () => {
  const codes = new Set(Array.from({ length: 2000 }, newBagCode));
  for (const c of codes) expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{6}$/);
  expect(codes.size).toBeGreaterThan(1990);
  const id = confirmed([["papa", 1]]);
  const [b] = ensureBags(id, SYSTEM);
  const typed = `${b.code.slice(0, 4)}-${b.code.slice(4)}`.toLowerCase().replace(/0/g, "o").replace(/1/g, "l");
  expect(normalizeCode(typed)).toBe(b.code);
  expect(bagByCode(typed)?.id).toBe(b.id);
});

test("FO-§2.0 rechaza códigos inválidos o inexistentes", () => {
  expect(bagByCode("")).toBeNull();
  expect(bagByCode("ZZZZZZ")).toBeNull();
  expect(bagByCode("1' OR '1'='1")).toBeNull();
  expect(bagByCode("UUUUUU")).toBeNull();
});

test("ARM-02 permite recoger en orden: lo duro primero, frío después, hojas y huevos al final", () => {
  const id = confirmed([["huevos", 1], ["lechuga", 1], ["papa", 1], ["tomate-redondo", 1]]);
  const names = data.orderItemsPicking(id).map((i) => i.name.toLowerCase());
  expect(names.findIndex((x) => x.includes("papa"))).toBeLessThan(names.findIndex((x) => x.includes("tomate")));
  expect(names.findIndex((x) => x.includes("tomate"))).toBeLessThan(names.findIndex((x) => x.includes("lechuga")));
  expect(names.at(-1)).toContain("huevos");
});

test("ARM-02 rechaza dejar productos sin orden de recolección", () => {
  const unset = (db().prepare("SELECT COUNT(*) AS n FROM products WHERE pick_order = 0").get() as { n: number }).n;
  expect(unset).toBe(0);
});
