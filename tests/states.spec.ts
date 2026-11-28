// P02: máquina de estados y libro inmutable, contra la base temporal de los tests de datos.
import { expect, test } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as data from "../src/lib/data";
import { db } from "../src/lib/db";
import * as logic from "../src/lib/logic";
import { EDGES, orderEvents, SHARED_ADMIN as ADMIN, SYSTEM, transition, type Actor } from "../src/lib/orders";

// Si otro archivo ya abrió la base en este proceso, se usa esa (db() es único por proceso).
if (!process.env.DB_PATH?.includes("verdu-")) {
  process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "verdu-states-")), "s.db");
}
const CLIENT: Actor = { kind: "cliente", id: "cliente:test" };
const WEBHOOK: Actor = { kind: "webhook", id: "mp" };
let seq = 0;

function newOrder(withCreditOf = 0) {
  const papa = data.listProducts().find((p) => p.slug === "papa")!;
  const phone = `11 3333 ${String(++seq).padStart(4, "0")}`;
  if (withCreditOf) {
    // Cliente verificado con saldo a favor previo.
    db().prepare("INSERT INTO customers (phone,name,address,zone,verified_at) VALUES (?,?,?,?,datetime('now'))").run(phone.replace(/\D/g, ""), "Con saldo", "x", "Palermo");
    const c = db().prepare("SELECT id FROM customers WHERE phone = ?").get(phone.replace(/\D/g, "")) as { id: number };
    db().prepare("INSERT INTO credits (customer_id, amount, reason) VALUES (?,?,'saldo inicial de test')").run(c.id, withCreditOf);
  }
  const date = logic.deliveryDates(new Date(), 1)[0];
  const r = data.createOrder({
    name: "Test", phone, address: "Gorriti 4500", zone: "Palermo", deliveryDate: date,
    window: "15 a 17 h", payment: "transferencia", notes: "", items: [{ productId: papa.id, qty: 3 }],
  });
  if (!r.ok) throw new Error(r.error);
  const row = db().prepare("SELECT id FROM orders WHERE number = ?").get(r.number) as { id: number };
  return data.getOrder(row.id)!.order;
}
const credits = (orderId: number) =>
  db().prepare("SELECT amount, reason, actor_kind FROM credits WHERE order_id = ? ORDER BY id").all(orderId) as {
    amount: number; reason: string; actor_kind: string;
  }[];
const status = (id: number) => data.getOrder(id)!.order.status;

test("FO-§1.0 permite el camino completo con un evento y su actor por paso", () => {
  const o = newOrder();
  const steps: [Parameters<typeof transition>[1], Actor, object?][] = [
    ["pagado", ADMIN, { amount: o.total }],
    ["confirmado", SYSTEM],
    ["en_armado", ADMIN],
    ["armado", SYSTEM], // al cerrar la última bolsa
    ["en_reparto", ADMIN],
    ["entregado", ADMIN],
  ];
  for (const [to, actor, opts] of steps) expect(transition(o.id, to, actor, opts as never)).toMatchObject({ ok: true, to });
  const ev = orderEvents(o.id);
  expect(ev.map((e) => e.to_status)).toEqual(["creado", "pagado", "confirmado", "en_armado", "armado", "en_reparto", "entregado"]);
  expect(ev.map((e) => e.actor_kind)).toEqual(["cliente", "staff", "sistema", "staff", "sistema", "staff", "staff"]);
  expect(ev.every((e, i) => i === 0 || e.from_status === ev[i - 1].to_status)).toBe(true);
});

test("FO-§1.0 rechaza saltos, estados terminales y actores sin permiso", () => {
  const o = newOrder();
  expect(transition(o.id, "armado", ADMIN)).toMatchObject({ ok: false });
  expect(transition(o.id, "entregado", ADMIN)).toMatchObject({ ok: false });
  expect(transition(o.id, "pagado", CLIENT, { amount: o.total })).toMatchObject({ ok: false, error: /permiso/ });
  expect(transition(o.id, "pagado", ADMIN, { amount: 1 })).toMatchObject({ ok: false, error: /monto/ });
  expect(transition(o.id, "pagado", WEBHOOK, { amount: o.total }).ok).toBe(true);
  expect(transition(o.id, "confirmado", CLIENT)).toMatchObject({ ok: false, error: /permiso/ });
  expect(transition(o.id, "confirmado", SYSTEM).ok).toBe(true);
  expect(transition(o.id, "cancelado", ADMIN, { reason: "test" })).toMatchObject({ ok: false });
  expect(transition(999999, "pagado", ADMIN)).toMatchObject({ ok: false, error: /no existe/ });
  expect(status(o.id)).toBe("confirmado");
  expect(orderEvents(o.id)).toHaveLength(3);
});

test("FO-§1.0 rechaza una entrega fallida sin motivo y permite con motivo", () => {
  const o = newOrder();
  for (const [to, a, x] of [["pagado", ADMIN, { amount: o.total }], ["confirmado", SYSTEM, {}], ["en_armado", ADMIN, {}], ["armado", SYSTEM, {}], ["en_reparto", ADMIN, {}]] as const)
    expect(transition(o.id, to, a, x).ok).toBe(true);
  expect(transition(o.id, "fallido", ADMIN, { reason: " " })).toMatchObject({ ok: false, error: /motivo/ });
  expect(transition(o.id, "fallido", ADMIN, { reason: "no atendió" }).ok).toBe(true);
  expect(orderEvents(o.id).at(-1)).toMatchObject({ to_status: "fallido", reason: "no atendió" });
});

test("FO-§1.0 rechaza en la base un cambio de estado sin evento", () => {
  const o = newOrder();
  expect(() => db().prepare("UPDATE orders SET status = 'pagado' WHERE id = ?").run(o.id)).toThrow(/sin evento/);
  expect(() => db().prepare("UPDATE orders SET status = 'inventado' WHERE id = ?").run(o.id)).toThrow(/estado inválido/);
  expect(status(o.id)).toBe("creado");
});

test("FO-§6.4 permite cancelar un pagado antes del cierre: reintegra lo pagado y devuelve el saldo usado, una sola vez", () => {
  const o = newOrder(5_000);
  expect(o.credit_applied).toBe(5_000);
  expect(transition(o.id, "pagado", ADMIN, { amount: o.total }).ok).toBe(true);
  expect(transition(o.id, "cancelado", CLIENT, { reason: "me arrepentí" }).ok).toBe(true);
  const rows = credits(o.id);
  expect(rows.map((r) => [r.amount, r.reason])).toEqual([
    [-5_000, "saldo usado"],
    [5_000, "reversión por cancelación"],
    [o.total, "reintegro por cancelación"],
  ]);
  expect(transition(o.id, "cancelado", CLIENT, { reason: "otra vez" }).ok).toBe(false);
  expect(credits(o.id)).toHaveLength(3);
});

test("FO-§6.4 rechaza cancelar un pagado después del cierre", () => {
  const o = newOrder();
  expect(transition(o.id, "pagado", ADMIN, { amount: o.total }).ok).toBe(true);
  const after = new Date(`${o.delivery_date}T12:00:00-03:00`); // el mismo día del reparto
  expect(transition(o.id, "cancelado", CLIENT, { reason: "tarde", now: after })).toMatchObject({ ok: false, error: /cierre/ });
  expect(status(o.id)).toBe("pagado");
});

test("FO-§6.3 rechaza editar o borrar una fila de saldo; permite solo agregar", () => {
  const o = newOrder(1_000);
  expect(() => db().prepare("UPDATE credits SET amount = 0 WHERE order_id = ?").run(o.id)).toThrow(/libro/);
  expect(() => db().prepare("DELETE FROM credits WHERE order_id = ?").run(o.id)).toThrow(/libro/);
  expect(credits(o.id)).toEqual([{ amount: -1_000, reason: "saldo usado", actor_kind: "cliente" }]);
});

test("FO-§6.11 permite registrar quién cambió precio, pesos y verificación", () => {
  const papa = data.listProducts().find((p) => p.slug === "papa")!;
  data.updateProduct(papa.id, { price: papa.price + 10, supplier: papa.supplier, bulto_qty: papa.bulto_qty, bulto_label: papa.bulto_label, active: true }, ADMIN);
  const last = db().prepare("SELECT * FROM audit_log ORDER BY id DESC LIMIT 1").get() as { entity: string; actor_id: string; before_json: string; after_json: string };
  expect(last).toMatchObject({ entity: "product", actor_id: "admin-compartido" });
  expect(JSON.parse(last.before_json).price).toBe(papa.price);
  expect(JSON.parse(last.after_json).price).toBe(papa.price + 10);
  data.updateProduct(papa.id, { price: papa.price, supplier: papa.supplier, bulto_qty: papa.bulto_qty, bulto_label: papa.bulto_label, active: true }, ADMIN);
});

test("FO-§6.11 rechaza editar o borrar eventos y auditoría", () => {
  expect(() => db().prepare("UPDATE order_events SET reason = 'x'").run()).toThrow(/solo agregar/);
  expect(() => db().prepare("DELETE FROM order_events").run()).toThrow(/solo agregar/);
  expect(() => db().prepare("DELETE FROM audit_log").run()).toThrow(/solo agregar/);
});

test("FO-§8.0 permite cierre del día manual: confirma pagados y cancela impagos", () => {
  const date = logic.deliveryDates(new Date(), 1)[0];
  const pagado = newOrder();
  const impago = newOrder();
  expect(transition(pagado.id, "pagado", ADMIN, { amount: pagado.total }).ok).toBe(true);
  const r = data.closeDay(date, ADMIN);
  expect(r.confirmados).toBeGreaterThanOrEqual(1);
  expect(status(pagado.id)).toBe("confirmado");
  expect(status(impago.id)).toBe("cancelado");
  expect(orderEvents(impago.id).at(-1)?.reason).toBe("sin pago al cierre del día");
});

test("FO-§8.0 rechaza que la lista de compra incluya pedidos sin confirmar", () => {
  const date = logic.deliveryDates(new Date(), 1)[0];
  const o = newOrder();
  const ids = data.itemsForDate(date).map((i) => i.order_id);
  expect(ids).not.toContain(o.id);
  expect(EDGES.filter((e) => e.interino).map((e) => `${e.from}>${e.to}:${e.interino}`)).toEqual([]);
});
