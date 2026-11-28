// Tests de la capa de datos contra una base SQLite temporal (sin navegador).
import { expect, test } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as data from "../src/lib/data";
import { db } from "../src/lib/db";
import * as logic from "../src/lib/logic";
import { SHARED_ADMIN as ADMIN, SYSTEM, transition } from "../src/lib/orders";

// La base se abre recién en el primer uso de db(), así que alcanza con fijar DB_PATH acá.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "verdu-data-"));
process.env.DB_PATH = path.join(dir, "data.db");
const rawDb = db;

function newOrder(name: string, phone: string) {
  const papa = data.listProducts().find((p) => p.slug === "papa")!;
  const date = logic.deliveryDates(new Date(), 1)[0];
  const r = data.createOrder({
    name, phone, address: "Gorriti 4500, 3° B", zone: "Palermo", deliveryDate: date,
    window: "15 a 17 h", payment: "transferencia", notes: "", items: [{ productId: papa.id, qty: 2 }],
  });
  if (!r.ok) throw new Error(r.error);
  const row = rawDb().prepare("SELECT id FROM orders WHERE number = ?").get(r.number) as { id: number };
  return data.getOrder(row.id)!;
}

const creditRows = (orderId: number) =>
  rawDb().prepare("SELECT amount, reason FROM credits WHERE order_id = ? ORDER BY id").all(orderId) as { amount: number; reason: string }[];

test.describe.serial("P00: saldo y libro", () => {
  let ana: ReturnType<typeof newOrder>;

  test("FO-§6.3 rechaza armar un pedido sin pagar", () => {
    ana = newOrder("Ana Prueba", "11 4444 0001");
    const item = ana.items[0].id;
    expect(() => data.saveWeights(ana.order.id, { [item]: 1.8 }, ADMIN)).toThrow(/estación/);
    expect(creditRows(ana.order.id)).toHaveLength(0);
    expect(data.getOrder(ana.order.id)!.order.status).toBe("creado");
  });

  test("FO-§6.3 rechaza pesos de un ítem de otro pedido", () => {
    const otro = newOrder("Otro", "11 4444 0099");
    expect(transition(ana.order.id, "pagado", ADMIN, { amount: ana.order.total }).ok).toBe(true);
    expect(transition(ana.order.id, "confirmado", SYSTEM).ok).toBe(true);
    expect(transition(ana.order.id, "en_armado", ADMIN).ok).toBe(true);
    expect(() => data.saveWeights(ana.order.id, { [otro.items[0].id]: 1 }, ADMIN)).toThrow(/otro pedido/);
  });

  test("FO-§6.3 permite corregir pesos agregando filas, sin borrar ninguna", () => {
    const item = ana.items[0].id;
    const price = ana.items[0].price;
    data.saveWeights(ana.order.id, { [item]: 1.8 }, ADMIN); // pesó 0,2 kg menos → a favor
    expect(data.getOrder(ana.order.id)!.order.status).toBe("armado");
    data.saveWeights(ana.order.id, { [item]: 2 }, ADMIN); // corrección: pesó justo
    data.saveWeights(ana.order.id, { [item]: 2 }, ADMIN); // repetir no agrega nada
    const rows = creditRows(ana.order.id);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({ amount: Math.round(price * 0.2), reason: "ajuste de peso" });
    expect(rows[1].reason).toBe("ajuste de peso (corrección)");
    expect(rows.reduce((s, r) => s + r.amount, 0)).toBe(0);
    data.saveWeights(ana.order.id, { [item]: 1.8 }, ADMIN);
    expect(data.customerCredit(ana.order.customer_id)).toBe(Math.round(price * 0.2));
  });

  test("CLI-01 rechaza usar el saldo o pisar el perfil con un teléfono sin verificar", () => {
    const impostor = newOrder("Impostor", "11 4444 0001");
    expect(impostor.order.credit_applied).toBe(0);
    expect(impostor.order.name).toBe("Impostor"); // el pedido guarda su propio nombre
    const perfil = rawDb().prepare("SELECT name FROM customers WHERE id = ?").get(ana.order.customer_id) as { name: string };
    expect(perfil.name).toBe("Ana Prueba");
    expect(data.getOrder(ana.order.id)!.order.name).toBe("Ana Prueba");
    expect(data.customerCredit(ana.order.customer_id)).toBeGreaterThan(0); // el saldo sigue intacto
  });

  test("CLI-01 permite usar el saldo cuando el número está verificado", () => {
    const saldo = data.customerCredit(ana.order.customer_id);
    data.verifyCustomer(ana.order.customer_id, ADMIN);
    const segundo = newOrder("Ana Prueba", "11 4444 0001");
    expect(segundo.order.credit_applied).toBe(saldo);
    expect(data.customerCredit(ana.order.customer_id)).toBe(0);
  });
});
