// P07 sin navegador: pago manual auditable y avisos manuales.
import { expect, test } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as data from "../src/lib/data";
import { db } from "../src/lib/db";
import { deliveryDates } from "../src/lib/logic";
import { enqueue, waLink } from "../src/lib/notifier";
import { SHARED_ADMIN as ADMIN, SYSTEM, transition, type Actor } from "../src/lib/orders";
import { confirmManualPayment, orderPayments } from "../src/lib/payments";

if (!process.env.DB_PATH?.includes("verdu-")) {
  process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "verdu-pay-")), "p.db");
}
const NOW = new Date("2031-06-02T15:00:00Z");
const ARMADOR: Actor = { kind: "staff", id: "staff:armador-test", role: "armador" };
let n = 0;
function newOrder() {
  const papa = data.listProducts().find((p) => p.slug === "papa")!;
  const r = data.createOrder(
    { name: "Pago Manual", phone: `11 6000 ${String(++n).padStart(4, "0")}`, address: "Gorriti 4500", zone: "Palermo",
      deliveryDate: deliveryDates(NOW, 1)[0], window: "15 a 17 h", payment: "transferencia", notes: "", items: [{ productId: papa.id, qty: 2 }] },
    NOW,
  );
  if (!r.ok) throw new Error(r.error);
  return db().prepare("SELECT id, total, status FROM orders WHERE number = ?").get(r.number) as { id: number; total: number; status: string };
}
const status = (id: number) => (db().prepare("SELECT status FROM orders WHERE id = ?").get(id) as { status: string }).status;
const notices = (id: number) =>
  db().prepare("SELECT kind, status, body, to_phone FROM notifications WHERE order_id = ? ORDER BY id").all(id) as {
    kind: string; status: string; body: string; to_phone: string;
  }[];

test("FO-§1.0 permite al admin confirmar un pago manual con el monto exacto y el comprobante, una sola vez", () => {
  const o = newOrder();
  expect(confirmManualPayment(o.id, o.total, "op 1234-5678", ADMIN, NOW)).toEqual({ ok: true });
  expect(status(o.id)).toBe("pagado");
  expect(orderPayments(o.id)).toEqual([
    expect.objectContaining({ provider: "manual", provider_payment_id: "transferencia:OP12345678", amount: o.total, actor_id: "admin-compartido" }),
  ]);
  expect(confirmManualPayment(o.id, o.total, "OP 1234 5678", ADMIN, NOW)).toMatchObject({ ok: false, error: /ya está cargado/ });
  expect(orderPayments(o.id)).toHaveLength(1);
});

test("FO-§1.0 rechaza el pago del armador, con otro monto, sin comprobante, repetido en otro pedido o vencido", () => {
  const o = newOrder();
  expect(confirmManualPayment(o.id, o.total, "ARM-0001", ARMADOR, NOW)).toMatchObject({ ok: false, error: /permiso/ });
  expect(confirmManualPayment(o.id, o.total - 1, "MAL-0001", ADMIN, NOW)).toMatchObject({ ok: false, error: /monto/ });
  expect(confirmManualPayment(o.id, o.total, "", ADMIN, NOW)).toMatchObject({ ok: false, error: /operación/ });
  const other = newOrder();
  expect(confirmManualPayment(other.id, other.total, "DUP-0001", ADMIN, NOW).ok).toBe(true);
  expect(confirmManualPayment(o.id, o.total, "dup 0001", ADMIN, NOW)).toMatchObject({ ok: false, error: /otro pedido/ });
  const late = new Date(NOW.getTime() + 3 * 3_600_000);
  expect(confirmManualPayment(o.id, o.total, "TARDE-01", ADMIN, late)).toMatchObject({ ok: false, error: /venció/ });
  expect(status(o.id)).toBe("creado");
  expect(orderPayments(o.id)).toHaveLength(0);
  // Ningún intento fallido dejó pago ni aviso de pago.
  expect(notices(o.id).map((x) => x.kind)).toEqual(["creado"]);
  expect(() => db().prepare("DELETE FROM payments").run()).toThrow(/solo agregar/);
});

test("FO-§6.3 permite que cada paso del pedido deje su aviso listo, sin mandarlo", () => {
  const o = newOrder();
  expect(confirmManualPayment(o.id, o.total, "AV-0001", ADMIN, NOW).ok).toBe(true);
  for (const [to, a] of [["confirmado", SYSTEM], ["en_armado", ADMIN], ["armado", SYSTEM], ["en_reparto", ADMIN], ["entregado", ADMIN]] as const)
    expect(transition(o.id, to, a, { now: NOW }).ok).toBe(true);
  const list = notices(o.id);
  expect(list.map((x) => x.kind)).toEqual(["creado", "pagado", "armado", "en_reparto", "entregado"]); // confirmado es interno
  expect(list.every((x) => x.status === "pendiente")).toBe(true);
  expect(list[0].body).toMatch(/recibimos tu pedido V-\d+/);
  expect(list.at(-1)!.body).toMatch(/Entregamos/);
});

test("FO-§6.3 rechaza duplicar un aviso por reintento y no avisa vencimientos de pedidos nunca pagados", () => {
  const o = newOrder();
  const conn = db();
  enqueue(conn, o.id, "credito", "claim:test-1", { amount: 1200, item: "Papa" });
  enqueue(conn, o.id, "credito", "claim:test-1", { amount: 1200, item: "Papa" });
  expect(notices(o.id).filter((x) => x.kind === "credito")).toHaveLength(1);
  expect(data.expireOrders(new Date(NOW.getTime() + 3 * 3_600_000))).toBeGreaterThanOrEqual(1);
  expect(status(o.id)).toBe("cancelado");
  expect(notices(o.id).map((x) => x.kind)).toEqual(["creado", "credito"]);
});

test("DEV-10 permite el aviso de crédito con el monto y el producto", () => {
  const o = newOrder();
  enqueue(db(), o.id, "credito", `claim:dev10-${o.id}`, { amount: 3400, item: "Tomate perita" });
  expect(notices(o.id).find((x) => x.kind === "credito")?.body).toBe("Te acreditamos $3.400 por Tomate perita como saldo a favor para el próximo pedido.");
});

test("DEV-10 rechaza marcar dos veces el mismo aviso: el segundo clic no abre WhatsApp de nuevo", () => {
  const o = newOrder();
  const id = (db().prepare("SELECT id FROM notifications WHERE order_id = ? AND kind = 'creado'").get(o.id) as { id: number }).id;
  const first = data.handleNotice(id, "enviado", ADMIN);
  expect(first?.to_phone).toMatch(/^11600/);
  expect(waLink(first!.to_phone, first!.body)).toMatch(/^https:\/\/wa\.me\/54911600\d+\?text=Hola/);
  expect(data.handleNotice(id, "enviado", ADMIN)).toBeNull();
  expect(data.handleNotice(id, "descartado", ADMIN)).toBeNull();
});

test("DIF-09 permite sumar el link de encuesta al aviso de entrega si está configurado", () => {
  process.env.SURVEY_URL = "https://forms.example/encuesta";
  try {
    const o = newOrder();
    expect(confirmManualPayment(o.id, o.total, `SV-${o.id}`, ADMIN, NOW).ok).toBe(true);
    for (const [to, a] of [["confirmado", SYSTEM], ["en_armado", ADMIN], ["armado", SYSTEM], ["en_reparto", ADMIN], ["entregado", ADMIN]] as const) transition(o.id, to, a, { now: NOW });
    expect(notices(o.id).at(-1)!.body).toContain("https://forms.example/encuesta");
  } finally {
    delete process.env.SURVEY_URL;
  }
});

test("DIF-03 rechaza mandar avisos solos: no hay canal automático, todos quedan como manuales pendientes", () => {
  const o = newOrder();
  const rows = db().prepare("SELECT channel, status FROM notifications WHERE order_id = ?").all(o.id) as { channel: string; status: string }[];
  expect(rows).toEqual([{ channel: "manual", status: "pendiente" }]);
});
