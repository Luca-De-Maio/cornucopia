// P16: carga y entrega por scans, fallidos y reprogramación (sin navegador).
import { expect, test } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { bagsOf, ensureBags } from "../src/lib/bags";
import * as data from "../src/lib/data";
import { db } from "../src/lib/db";
import { deliverBag, driverStops, failDelivery, loadBag, reschedule } from "../src/lib/delivery";
import { deliveryDates } from "../src/lib/logic";
import { SHARED_ADMIN as ADMIN, orderEvents, SYSTEM, transition, type Actor } from "../src/lib/orders";
import { closeBag, resolveItem, startBag, stationItems } from "../src/lib/packing";
import { confirmManualPayment } from "../src/lib/payments";

if (!process.env.DB_PATH?.includes("verdu-")) {
  process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "verdu-del-")), "d.db");
}
process.env.REVIEW_EVERY = "0";
const NOW = new Date("2032-04-05T15:00:00Z");
const DATE = deliveryDates(NOW, 1)[0];
const REP: Actor = { kind: "staff", id: "staff:rep1", role: "repartidor" };
const ARM: Actor = { kind: "staff", id: "staff:arm1", role: "armador" };
let n = Math.floor(Math.random() * 5000);
const prod = (slug: string) => data.listProducts().find((p) => p.slug === slug)!;
const status = (id: number) => (db().prepare("SELECT status FROM orders WHERE id = ?").get(id) as { status: string }).status;

/** Pedido armado de verdad por la estación, con sus bolsas. */
function packed(items: [string, number][] = [["papa", 9], ["cebolla", 6], ["lechuga", 1]]) {
  const r = data.createOrder(
    { name: "Reparto Test", phone: `11 6700 ${String(++n).padStart(4, "0")}`, address: "Gorriti 4500, 3° B", zone: "Palermo", deliveryDate: DATE, window: "15 a 17 h",
      payment: "transferencia", notes: "", items: items.map(([s, q]) => ({ productId: prod(s).id, qty: q })) },
    NOW,
  );
  if (!r.ok) throw new Error(r.error);
  const id = data.getOrderByNumber(r.number)!;
  const total = (db().prepare("SELECT total FROM orders WHERE id = ?").get(id) as { total: number }).total;
  confirmManualPayment(id, total, `REP-${id}`, ADMIN, NOW);
  transition(id, "confirmado", SYSTEM, { now: NOW });
  for (const b of ensureBags(id, SYSTEM)) {
    startBag(b.id, ARM);
    for (const i of stationItems(b.id)) resolveItem(b.id, i.item_id, i.unit === "kg" ? { kind: "peso", kg: i.qty } : { kind: "ok" }, ARM);
    expect(closeBag(b.id, ARM).ok).toBe(true);
  }
  expect(status(id)).toBe("armado");
  return { id, number: r.number, bags: bagsOf(id) };
}

test("FO-§4.3 permite cargar todas las bolsas → en_reparto, y entregar con un scan", () => {
  const o = packed();
  expect(o.bags.length).toBeGreaterThanOrEqual(2);
  const first = loadBag(o.bags[0].code, REP, DATE);
  expect(first).toMatchObject({ ok: true, message: new RegExp(`falta la bolsa ${o.bags[1].letter}`) });
  expect(status(o.id)).toBe("armado");
  for (const b of o.bags.slice(1)) expect(loadBag(b.code, REP, DATE).ok).toBe(true);
  expect(status(o.id)).toBe("en_reparto");
  expect(deliverBag(o.bags.at(-1)!.code, REP, DATE)).toMatchObject({ ok: true });
  expect(status(o.id)).toBe("entregado");
  expect(orderEvents(o.id).at(-1)).toMatchObject({ to_status: "entregado", actor_id: REP.id });
  const att = db().prepare("SELECT outcome, actor_id FROM delivery_attempts WHERE order_id = ?").all(o.id);
  expect(att).toEqual([{ outcome: "entregado", actor_id: REP.id }]);
});

test("FO-§4.3 rechaza salir con una bolsa de menos, otro día, sin rol o entregar sin estar en camino", () => {
  const o = packed();
  expect(transition(o.id, "en_reparto", REP)).toMatchObject({ ok: false, error: /Faltan cargar/ });
  expect(loadBag(o.bags[0].code, REP, "2032-01-01")).toMatchObject({ ok: false, error: /hoy/ });
  expect(loadBag(o.bags[0].code, ARM, DATE)).toMatchObject({ ok: false, error: /permiso/ });
  expect(loadBag("ZZZZZZ", REP, DATE)).toMatchObject({ ok: false, error: /No existe/ });
  expect(deliverBag(o.bags[0].code, REP, DATE)).toMatchObject({ ok: false, error: /no está en camino/ });
  loadBag(o.bags[0].code, REP, DATE);
  expect(transition(o.id, "en_reparto", REP)).toMatchObject({ ok: false, error: /Faltan cargar/ });
});

test("FO-§4.3 rechaza duplicar un scan repetido y editar o borrar scans", () => {
  const o = packed([["papa", 1]]);
  expect(loadBag(o.bags[0].code, REP, DATE).ok).toBe(true);
  expect(loadBag(o.bags[0].code, REP, DATE)).toMatchObject({ ok: false, error: /ya está cargado/ });
  const scans = db().prepare("SELECT COUNT(*) AS n FROM bag_scans WHERE bag_id = ?").get(o.bags[0].id) as { n: number };
  expect(scans.n).toBe(1);
  expect(() => db().prepare("DELETE FROM bag_scans WHERE bag_id = ?").run(o.bags[0].id)).toThrow(/no se borra/);
  expect(() => db().prepare("UPDATE bag_scans SET actor_id = 'x' WHERE bag_id = ?").run(o.bags[0].id)).toThrow(/no se edita/);
});

test("FO-§4.3 permite marcar fallido con motivo y reprogramar como admin, referido al intento", () => {
  const o = packed([["papa", 1]]);
  loadBag(o.bags[0].code, REP, DATE);
  expect(failDelivery(o.id, "no", REP)).toMatchObject({ ok: false, error: /motivo/ });
  expect(failDelivery(o.id, "no atiende nadie", REP).ok).toBe(true);
  expect(status(o.id)).toBe("fallido");
  expect(reschedule(o.id, "vuelve el jueves", REP)).toMatchObject({ ok: false, error: /permiso/ });
  expect(reschedule(o.id, "vuelve el jueves", ADMIN).ok).toBe(true);
  expect(orderEvents(o.id).at(-1)?.reason).toMatch(/intento #\d+/);
});

test("FO-§1.0 rechaza reprogramar sin un intento fallido registrado", () => {
  const o = packed([["papa", 1]]);
  expect(reschedule(o.id, "porque sí", ADMIN)).toMatchObject({ ok: false, error: /intento fallido/ });
});

test("FO-§1.0 permite al admin cargar a mano: queda el actor en el historial", () => {
  const o = packed([["papa", 1]]);
  expect(transition(o.id, "en_reparto", ADMIN).ok).toBe(true);
  expect(orderEvents(o.id).at(-1)).toMatchObject({ to_status: "en_reparto", actor_id: ADMIN.id });
});

test("RUT-10 permite ver las paradas con bolsas, nota y un Navegar que no lleva datos personales", () => {
  const o = packed([["papa", 1]]);
  const s = driverStops(DATE, DATE).find((x) => x.id === o.id)!;
  expect(s).toMatchObject({ bags: 1, loaded: 0, status: "armado" });
  expect(s.nav).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=/);
  expect(decodeURIComponent(s.nav)).not.toMatch(/3° B|Reparto Test|116700/);
});

test("RUT-10 rechaza mostrar en el reparto pedidos sin armar", () => {
  const r = data.createOrder(
    { name: "Sin armar", phone: `11 6700 ${String(++n).padStart(4, "0")}`, address: "Gorriti 4500", zone: "Palermo", deliveryDate: DATE, window: "15 a 17 h",
      payment: "transferencia", notes: "", items: [{ productId: prod("papa").id, qty: 1 }] },
    NOW,
  );
  if (!r.ok) throw new Error(r.error);
  expect(driverStops(DATE, DATE).map((s) => s.number)).not.toContain(r.number);
});

test("RUT-11 permite ver el teléfono solo el día del reparto y hasta entregar", () => {
  const o = packed([["papa", 1]]);
  expect(driverStops(DATE, DATE).find((x) => x.id === o.id)!.phone).toMatch(/^116700/);
});

test("RUT-11 rechaza mostrar el teléfono después de entregar o fuera del día", () => {
  const o = packed([["papa", 1]]);
  expect(driverStops(DATE, "2099-01-01").find((x) => x.id === o.id)!.phone).toBeNull();
  loadBag(o.bags[0].code, REP, DATE);
  deliverBag(o.bags[0].code, REP, DATE);
  expect(driverStops(DATE, DATE).find((x) => x.id === o.id)!.phone).toBeNull();
});

test("FO-§6.12 rechaza cargar o entregar una bolsa de otra fecha aunque el código exista", () => {
  const o = packed([["papa", 1]]);
  const other = deliveryDates(NOW, 2)[1];
  expect(loadBag(o.bags[0].code, REP, other)).toMatchObject({ ok: false, error: /hoy/ });
  expect(deliverBag(o.bags[0].code, REP, other)).toMatchObject({ ok: false, error: /hoy/ });
});

test("FO-§6.12 permite operar con el código validado contra la base y la fecha del servidor", () => {
  const o = packed([["papa", 1]]);
  const typed = `${o.bags[0].code.slice(0, 4)}-${o.bags[0].code.slice(4)}`.toLowerCase();
  expect(loadBag(typed, REP, DATE, { manual: true }).ok).toBe(true);
  expect((db().prepare("SELECT manual FROM bag_scans WHERE bag_id = ?").get(o.bags[0].id) as { manual: number }).manual).toBe(1);
});
