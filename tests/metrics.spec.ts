// P19 del plan (P18 del tablero): métricas del cierre con un día de datos conocidos.
import { expect, test } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ensureBags } from "../src/lib/bags";
import { fileClaim } from "../src/lib/claims";
import * as data from "../src/lib/data";
import { db } from "../src/lib/db";
import { deliverBag, failDelivery, loadBag } from "../src/lib/delivery";
import { deliveryDates } from "../src/lib/logic";
import { claimMetrics, closings, dayMetrics, flaggedProducts, saveClosing, suggestionMetrics } from "../src/lib/metrics";
import { SHARED_ADMIN as ADMIN, SYSTEM, transition, type Actor } from "../src/lib/orders";
import { closeBag, resolveItem, startBag, stationItems } from "../src/lib/packing";
import { confirmManualPayment } from "../src/lib/payments";

if (!process.env.DB_PATH?.includes("verdu-")) {
  process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "verdu-met-")), "m.db");
}
process.env.REVIEW_EVERY = "0";
const NOW = new Date("2032-07-05T15:00:00Z");
const DATE = deliveryDates(NOW, 1)[0];
const ARM: Actor = { kind: "staff", id: "staff:arm-met", role: "armador" };
const REP: Actor = { kind: "staff", id: "staff:rep-met", role: "repartidor" };
let n = Math.floor(Math.random() * 5000);
const prod = (slug: string) => data.listProducts().find((p) => p.slug === slug)!;

function run(items: [string, number][], o: { missing?: string; fail?: boolean; packed: [string, string]; deliveredAt?: string }) {
  const r = data.createOrder(
    { name: "Métrica Test", phone: `11 7000 ${String(++n).padStart(4, "0")}`, address: "Gorriti 4500", zone: "Palermo", deliveryDate: DATE, window: "15 a 17 h",
      payment: "transferencia", notes: "", items: items.map(([s, q]) => ({ productId: prod(s).id, qty: q })) },
    NOW,
  );
  if (!r.ok) throw new Error(r.error);
  const id = data.getOrderByNumber(r.number)!;
  const total = (db().prepare("SELECT total FROM orders WHERE id = ?").get(id) as { total: number }).total;
  confirmManualPayment(id, total, `MET-${id}`, ADMIN, NOW);
  transition(id, "confirmado", SYSTEM, { now: NOW });
  const bags = ensureBags(id, SYSTEM);
  expect(bags).toHaveLength(1);
  for (const b of bags) {
    startBag(b.id, ARM);
    for (const i of stationItems(b.id))
      resolveItem(b.id, i.item_id, i.name === o.missing ? { kind: "falta", mode: "reintegrar" } : i.unit === "kg" ? { kind: "peso", kg: i.qty } : { kind: "ok" }, ARM);
    closeBag(b.id, ARM);
    db().prepare("UPDATE bags SET started_at = ?, closed_at = ? WHERE id = ?").run(`${DATE}T${o.packed[0]}:00.000Z`, `${DATE}T${o.packed[1]}:00.000Z`, b.id);
    loadBag(b.code, REP, DATE);
  }
  if (o.fail) failDelivery(id, "no había nadie", REP);
  else deliverBag(bags[0].code, REP, DATE);
  const items2 = db().prepare("SELECT id, name FROM order_items WHERE order_id = ?").all(id) as { id: number; name: string }[];
  return { id, number: r.number, token: r.token, items: items2 };
}
const get = (key: string) => dayMetrics(DATE).find((m) => m.key === key)!;

test.describe.serial("día de prueba", () => {
  let a: ReturnType<typeof run>;
  test.beforeAll(() => {
    a = run([["papa", 2], ["morron-rojo", 1]], { packed: ["13:00", "13:05"] });
    const b = run([["papa", 1], ["cebolla", 1]], { missing: "Cebolla", packed: ["13:10", "13:17"] });
    run([["papa", 1]], { fail: true, packed: ["13:20", "13:26"] });
    // Reclamo «faltó» en A (antes de fijar la hora de entrega: está dentro de las 24 h).
    expect(fileClaim(a.number, a.token, { itemId: a.items.find((i) => i.name === "Papa")!.id, kind: "faltante", qty: 0.5, reason: "faltaba media papa" }).ok).toBe(true);
    // Entregas: A 16:30 (dentro de 15 a 17 h), B 17:30 (tarde). Hora Argentina = UTC − 3.
    db().prepare("UPDATE orders SET delivered_at = ? WHERE id = ?").run(`${DATE} 19:30:00`, a.id);
    db().prepare("UPDATE orders SET delivered_at = ? WHERE id = ?").run(`${DATE} 20:30:00`, b.id);
  });

  test("FO-§7.2 permite calcular cada fórmula del cierre sobre un día conocido", () => {
    expect(get("armado_min")).toMatchObject({ value: 6, num: 18, den: 3 });
    expect(get("faltantes")).toMatchObject({ value: 20, num: 1, den: 5 });
    expect(get("errores")).toMatchObject({ value: 50, num: 1, den: 2 });
    expect(get("a_tiempo")).toMatchObject({ value: 50, num: 1, den: 2 });
    expect(get("fallidas")).toMatchObject({ value: 33.3, num: 1, den: 3 });
    expect(get("min_parada")).toMatchObject({ value: 60, num: 60, den: 1 });
    expect(get("bolsas")).toMatchObject({ value: 1, num: 3, den: 3 });
    expect(get("bolsas_error")).toMatchObject({ value: 0 });
    expect(get("kg_pedido").den).toBe(3);
  });

  test("FO-§7.2 rechaza inventar datos: sin costo de packaging, sin compra o sin pedidos da «sin datos»", () => {
    delete process.env.PACKAGING_COST_PER_BAG;
    expect(get("packaging")).toMatchObject({ value: null, note: /PACKAGING_COST_PER_BAG/ });
    expect(get("merma")).toMatchObject({ value: null });
    process.env.PACKAGING_COST_PER_BAG = "150";
    expect(get("packaging")).toMatchObject({ value: 150, num: 450 });
    delete process.env.PACKAGING_COST_PER_BAG;
    for (const m of dayMetrics("2099-01-01")) expect(m.value, m.key).toBeNull();
  });

  test("DEV-09 permite medir reclamos por pedido, por producto y por armador", () => {
    const cm = claimMetrics(DATE, DATE);
    expect(cm.claimsPerOrder).toEqual({ num: 1, den: 2, value: 50 });
    expect(cm.byProduct).toEqual([{ product_id: prod("papa").id, name: "Papa", n: 1 }]);
    expect(cm.byPacker).toEqual([{ packer: ARM.id, n: 1 }]);
    expect(cm.refundedPerSale.value).toBeGreaterThan(0);
  });

  test("DEV-09 rechaza marcar en Compra un producto con un solo reclamo; con dos en la semana, sí", () => {
    expect(flaggedProducts(DATE).has(prod("papa").id)).toBe(false);
    expect(fileClaim(a.number, a.token, { itemId: a.items.find((i) => i.name === "Papa")!.id, kind: "calidad", qty: 0.5, reason: "la otra mitad estaba blanda" }, new Date(`${DATE}T20:00:00Z`)).ok).toBe(true);
    expect(flaggedProducts(DATE).has(prod("papa").id)).toBe(true);
  });

  test("FO-§7.2 permite guardar el cierre en versiones, sin pisar ni borrar las anteriores", () => {
    const v1 = saveClosing(DATE, ADMIN, "llovió");
    const v2 = saveClosing(DATE, ADMIN);
    expect(v1).toMatchObject({ ok: true });
    expect(v2).toMatchObject({ ok: true, version: v1.ok ? v1.version + 1 : 0 });
    expect(closings(DATE)[0].version).toBe(v2.ok ? v2.version : 0);
    expect(saveClosing(DATE, ARM)).toMatchObject({ ok: false, error: /admin/ });
    expect(() => db().prepare("DELETE FROM day_closings WHERE delivery_date = ?").run(DATE)).toThrow(/no se borra/);
  });
});

test("SUG-03 permite medir el % aceptado sin cambios, contando las aceptaciones iguales", () => {
  const ins = db().prepare("INSERT INTO suggestions (kind, entity, entity_id, suggested_json, accepted_json, accepted_by) VALUES (?,?,?,?,?,'t')");
  const k = `prueba-${n}`;
  for (const acc of [2, 2, 2, 3]) ins.run(k, "x", "1", JSON.stringify({ bultos: 2 }), JSON.stringify({ bultos: acc }));
  expect(suggestionMetrics().find((x) => x.kind === k)).toEqual({ kind: k, n: 4, unchangedPct: 75, meanCorrectionPct: 12.5, review: false });
});

test("SUG-03 rechaza seguir sin revisar una sugerencia que se corrige más del 30 %, sin cambiar la configuración sola", () => {
  const ins = db().prepare("INSERT INTO suggestions (kind, entity, entity_id, suggested_json, accepted_json, accepted_by) VALUES (?,?,?,?,?,'t')");
  const k = `prueba-r-${n}`;
  for (const acc of [1, 2]) ins.run(k, "x", "1", JSON.stringify({ ambiente: 1, frio: 0 }), JSON.stringify({ ambiente: acc, frio: 0 }));
  const before = db().prepare("SELECT liters_per_kg FROM products ORDER BY id LIMIT 5").all();
  expect(suggestionMetrics().find((x) => x.kind === k)).toMatchObject({ unchangedPct: 50, review: true });
  expect(db().prepare("SELECT liters_per_kg FROM products ORDER BY id LIMIT 5").all()).toEqual(before);
});
