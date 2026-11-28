// P19 del tablero (P22 del plan): ensayo de un día completo de punta a punta, sin navegador.
// 5 familias (una con agregado) → pago → cierre → compra → faltante al armar → ruta → carga → 4 entregas + 1 fallida
// → reclamo → métricas. Repetir las operaciones no duplica plata ni eventos.
import { expect, test } from "@playwright/test";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { bagsOf } from "../src/lib/bags";
import { fileClaim } from "../src/lib/claims";
import * as data from "../src/lib/data";
import { db } from "../src/lib/db";
import { deliverBag, failDelivery, loadBag } from "../src/lib/delivery";
import { deliveryDates } from "../src/lib/logic";
import { dayMetrics, saveClosing } from "../src/lib/metrics";
import { SHARED_ADMIN as ADMIN, SYSTEM, type Actor } from "../src/lib/orders";
import { closeBag, resolveItem, startBag, stationItems } from "../src/lib/packing";
import { confirmManualPayment } from "../src/lib/payments";
import { acceptPurchase, dayPurchases, receivePurchase } from "../src/lib/purchases";

if (!process.env.DB_PATH?.includes("verdu-")) {
  process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "verdu-day-")), "day.db");
}
process.env.REVIEW_EVERY = "0";
const NOW = new Date("2032-08-02T15:00:00Z");
const DATE = deliveryDates(NOW, 1)[0];
const ARM: Actor = { kind: "staff", id: "staff:arm-day", role: "armador" };
const REP: Actor = { kind: "staff", id: "staff:rep-day", role: "repartidor" };
const prod = (slug: string) => data.listProducts().find((p) => p.slug === slug)!;
const status = (id: number) => (db().prepare("SELECT status FROM orders WHERE id = ?").get(id) as { status: string }).status;
const ledger = () => db().prepare("SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS s FROM credits").get() as { n: number; s: number };
const events = () => (db().prepare("SELECT COUNT(*) AS n FROM order_events").get() as { n: number }).n;
const tag = crypto.randomInt(1000, 9999);

test("FO-§9.0 permite un día completo de punta a punta sin duplicar plata ni eventos al repetir", () => {
  // 1) Cinco familias; la primera suma un agregado.
  const baskets: [string, number][][] = [
    [["papa", 2], ["cebolla", 1], ["tomate-redondo", 1]],
    [["papa", 1], ["banana", 1]],
    [["zanahoria", 1], ["morron-rojo", 2]],
    [["papa", 1], ["lechuga", 1]],
    [["naranja", 2]],
  ];
  const fam = baskets.map((items, k) => {
    const key = crypto.randomUUID();
    const input = {
      name: `Ensayo ${k + 1}`, phone: `11 71${tag} ${String(k).padStart(3, "0")}`, address: "Gorriti 4500, 3° B", zone: "Palermo", deliveryDate: DATE,
      window: "15 a 17 h", payment: "transferencia", notes: "", checkoutKey: key, items: items.map(([s, q]) => ({ productId: prod(s).id, qty: q })),
    };
    const r = data.createOrder(input, NOW);
    if (!r.ok) throw new Error(r.error);
    // Doble clic en «Confirmar»: mismo pedido.
    expect(data.createOrder(input, NOW)).toMatchObject({ ok: true, number: r.number });
    return { id: data.getOrderByNumber(r.number)!, number: r.number, token: r.token };
  });
  const total = (id: number) => (db().prepare("SELECT total FROM orders WHERE id = ?").get(id) as { total: number }).total;

  // 2) Pagos (el segundo intento con el mismo comprobante no acredita de nuevo).
  for (const f of fam) {
    expect(confirmManualPayment(f.id, total(f.id), `ENS-${tag}-${f.id}`, ADMIN, NOW).ok).toBe(true);
    expect(confirmManualPayment(f.id, total(f.id), `ENS-${tag}-${f.id}`, ADMIN, NOW).ok).toBe(false);
  }
  const addOn = data.createAddOn(fam[0].id, [{ productId: prod("palta-hass").id, qty: 1 }], { kind: "cliente", id: "cliente:ensayo" }, { checkoutKey: crypto.randomUUID(), now: NOW });
  if (!addOn.ok) throw new Error(addOn.error);
  const kid = data.getOrderByNumber(addOn.number)!;
  expect(confirmManualPayment(kid, total(kid), `ENS-${tag}-A`, ADMIN, NOW).ok).toBe(true);

  // 3) Cierre del día (dos veces: la segunda no hace nada).
  data.closeDay(DATE, SYSTEM);
  const afterClose = events();
  data.closeDay(DATE, SYSTEM);
  expect(events()).toBe(afterClose);
  for (const f of [...fam.map((x) => x.id), kid]) expect(status(f)).toBe("confirmado");

  // 4) Compra: se acepta lo sugerido y se recibe; la cebolla llega corta.
  const buy = dayPurchases(DATE);
  expect(acceptPurchase(DATE, Object.fromEntries(buy.map((r) => [r.product_id, r.suggested_bultos])), ADMIN).ok).toBe(true);
  for (const r of buy) {
    const got = r.name === "Cebolla" ? 0 : r.suggested_bultos * r.bulto_qty;
    expect(receivePurchase(DATE, r.product_id, { receivedQty: got, costTotal: 1000, discardQty: 0 }, ADMIN).ok).toBe(true);
  }

  // 5) Armado por bolsa: la cebolla falta (se reintegra una vez).
  const before = ledger();
  for (const f of fam) {
    for (const b of bagsOf(f.id)) {
      expect(startBag(b.id, ARM).ok).toBe(true);
      for (const i of stationItems(b.id)) {
        const act = i.name === "Cebolla" ? { kind: "falta" as const, mode: "reintegrar" as const } : i.unit === "kg" ? { kind: "peso" as const, kg: i.qty } : { kind: "ok" as const };
        expect(resolveItem(b.id, i.item_id, act, ARM).ok, i.name).toBe(true);
        expect(resolveItem(b.id, i.item_id, act, ARM).ok).toBe(false); // repetir no vuelve a reintegrar
      }
      expect(closeBag(b.id, ARM).ok).toBe(true);
    }
  }
  for (const f of [...fam.map((x) => x.id), kid]) expect(status(f)).toBe("armado");
  const reintegro = ledger().s - before.s;
  expect(reintegro).toBe(prod("cebolla").price);

  // 6) Ruta a mano (P15 sugerida espera d06) y carga: todas las bolsas.
  fam.forEach((f, k) => data.setRouteOrder(f.id, k + 1));
  for (const f of fam) for (const b of bagsOf(f.id)) expect(loadBag(b.code, REP, DATE).ok).toBe(true);
  for (const f of [...fam.map((x) => x.id), kid]) expect(status(f)).toBe("en_reparto");

  // 7) Cuatro entregas y una fallida. Repetir la entrega no duplica.
  fam.slice(0, 4).forEach((f) => {
    const code = bagsOf(f.id)[0].code;
    expect(deliverBag(code, REP, DATE).ok).toBe(true);
    expect(deliverBag(code, REP, DATE).ok).toBe(false);
  });
  expect(failDelivery(fam[4].id, "no atendió nadie", REP).ok).toBe(true);
  expect(status(kid)).toBe("entregado"); // el agregado viajó y se entregó con su padre
  expect(status(fam[4].id)).toBe("fallido");

  // 8) Reclamo de calidad (sin foto mientras no exista P11): se aprueba solo, una sola vez.
  const banana = (db().prepare("SELECT id FROM order_items WHERE order_id = ? AND name = 'Banana'").get(fam[1].id) as { id: number }).id;
  const c1 = fileClaim(fam[1].number, fam[1].token, { itemId: banana, kind: "calidad", qty: 1, reason: "estaban pasadas" });
  expect(c1).toMatchObject({ ok: true, status: "aprobado" });
  expect(fileClaim(fam[1].number, fam[1].token, { itemId: banana, kind: "calidad", qty: 1, reason: "estaban pasadas" }).ok).toBe(false);

  // 9) Métricas del día y cierre guardado.
  const m = Object.fromEntries(dayMetrics(DATE).map((x) => [x.key, x]));
  expect(m.fallidas).toMatchObject({ num: 1, den: 5 });
  expect(m.kg_pedido.den).toBe(5); // el agregado no cuenta como otro pedido
  expect(m.faltantes.num).toBe(1);
  expect(saveClosing(DATE, ADMIN, "ensayo").ok).toBe(true);

  // Sin duplicados en el libro: cada op_key una sola vez.
  const dup = db().prepare("SELECT op_key, COUNT(*) AS n FROM credits WHERE op_key IS NOT NULL GROUP BY op_key HAVING n > 1").all();
  expect(dup).toEqual([]);
  const dupNotices = db().prepare("SELECT event_key, COUNT(*) AS n FROM notifications GROUP BY event_key HAVING n > 1").all();
  expect(dupNotices).toEqual([]);
});

test("FO-§9.0 rechaza saltear el orden: sin pago no se arma, sin armar no se carga, sin cargar no se entrega", () => {
  const r = data.createOrder(
    { name: "Fuera de orden", phone: `11 72${tag} 001`, address: "Gorriti 4500", zone: "Palermo", deliveryDate: DATE, window: "15 a 17 h",
      payment: "transferencia", notes: "", items: [{ productId: prod("papa").id, qty: 1 }] },
    NOW,
  );
  if (!r.ok) throw new Error(r.error);
  const id = data.getOrderByNumber(r.number)!;
  expect(bagsOf(id)).toEqual([]);
  expect(() => data.saveWeights(id, {}, ADMIN)).toThrow();
  expect(failDelivery(id, "no estaba", REP).ok).toBe(false);
  expect(status(id)).toBe("creado");
});
