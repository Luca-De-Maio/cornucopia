// P06 sin navegador: trámite de arrepentimiento y número de factura manual.
import { expect, test } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MAX_WITHDRAWALS_PER_IP_HOUR, requestWithdrawal } from "../src/lib/claims";
import * as data from "../src/lib/data";
import { db } from "../src/lib/db";
import { deliveryDates } from "../src/lib/logic";
import { SHARED_ADMIN as ADMIN } from "../src/lib/orders";

if (!process.env.DB_PATH?.includes("verdu-")) {
  process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "verdu-legal-")), "l.db");
}
const NOW = new Date("2031-05-05T15:00:00Z");
let n = 0;
function newOrder(phone: string) {
  const papa = data.listProducts().find((p) => p.slug === "papa")!;
  const r = data.createOrder(
    { name: "Legal", phone, address: "Gorriti 4500", zone: "Palermo", deliveryDate: deliveryDates(NOW, 1)[0], window: "15 a 17 h",
      payment: "transferencia", notes: "", items: [{ productId: papa.id, qty: 1 }], termsVersion: "borrador-2026-11-27" },
    NOW,
  );
  if (!r.ok) throw new Error(r.error);
  return r;
}
const claim = (code: string) =>
  db().prepare("SELECT order_id, kind, status, created_by FROM claims WHERE code = ?").get(code) as {
    order_id: number | null; kind: string; status: string; created_by: string;
  };

test("DEV-01 permite pedir el arrepentimiento con número y teléfono: código de trámite enlazado al pedido, sin cancelar", () => {
  const phone = `11 5000 ${String(++n).padStart(4, "0")}`;
  const o = newOrder(phone);
  const r = requestWithdrawal({ number: o.number.toLowerCase(), phone, reason: "me equivoqué", ip: "10.1.1.1" }, NOW);
  if (!r.ok) throw new Error(r.error);
  expect(r.code).toMatch(/^AR-[2-9A-HJ-NP-Z]{8}$/);
  const id = (db().prepare("SELECT id, status, terms_version, consent_at FROM orders WHERE number = ?").get(o.number) as { id: number; status: string; terms_version: string; consent_at: string });
  expect(claim(r.code)).toEqual({ order_id: id.id, kind: "arrepentimiento", status: "abierto", created_by: "cliente:formulario" });
  expect(id.status).toBe("creado");
  expect(id.terms_version).toBe("borrador-2026-11-27");
  expect(id.consent_at).toBe(NOW.toISOString());
});

test("DEV-01 rechaza revelar si un pedido existe y limita los pedidos abusivos por conexión", () => {
  const phone = `11 5000 ${String(++n).padStart(4, "0")}`;
  const o = newOrder(phone);
  const real = requestWithdrawal({ number: o.number, phone, reason: "", ip: "10.2.2.2" }, NOW);
  const wrongPhone = requestWithdrawal({ number: o.number, phone: "11 9999 9999", reason: "", ip: "10.2.2.3" }, NOW);
  const missing = requestWithdrawal({ number: "V-999999", phone, reason: "", ip: "10.2.2.4" }, NOW);
  // Las tres respuestas tienen la misma forma: un código, sin datos del pedido.
  for (const r of [real, wrongPhone, missing]) {
    expect(r.ok).toBe(true);
    expect(Object.keys(r).sort()).toEqual(["code", "ok"]);
  }
  if (!wrongPhone.ok || !missing.ok) return;
  expect(claim(wrongPhone.code).order_id).toBeNull();
  expect(claim(missing.code).order_id).toBeNull();
  expect(requestWithdrawal({ number: "142", phone, reason: "" }, NOW)).toMatchObject({ ok: false });
  const ip = "10.3.3.3";
  for (let i = 0; i < MAX_WITHDRAWALS_PER_IP_HOUR; i++) expect(requestWithdrawal({ number: "V-0001", phone, reason: "", ip }, NOW).ok).toBe(true);
  expect(requestWithdrawal({ number: "V-0001", phone, reason: "", ip }, NOW)).toMatchObject({ ok: false, error: /muchas solicitudes/ });
  expect(requestWithdrawal({ number: "V-0001", phone, reason: "", ip }, new Date(NOW.getTime() + 3_600_001)).ok).toBe(true);
});

test("DIF-07 permite cargar a mano el número de factura y queda auditado", () => {
  const o = newOrder(`11 5000 ${String(++n).padStart(4, "0")}`);
  const id = (db().prepare("SELECT id FROM orders WHERE number = ?").get(o.number) as { id: number }).id;
  expect(data.setInvoiceNumber(id, "0002-00000015", ADMIN)).toEqual({ ok: true });
  const a = db().prepare("SELECT action, after_json FROM audit_log WHERE entity = 'order' AND entity_id = ? ORDER BY id DESC").get(String(id)) as { action: string; after_json: string };
  expect(a.action).toBe("factura");
  expect(JSON.parse(a.after_json).invoice_number).toBe("0002-00000015");
});

test("DIF-07 rechaza un número de factura mal escrito o repetido", () => {
  const a = newOrder(`11 5000 ${String(++n).padStart(4, "0")}`);
  const b = newOrder(`11 5000 ${String(++n).padStart(4, "0")}`);
  const idOf = (num: string) => (db().prepare("SELECT id FROM orders WHERE number = ?").get(num) as { id: number }).id;
  expect(data.setInvoiceNumber(idOf(a.number), "factura 15", ADMIN)).toMatchObject({ ok: false, error: /Formato/ });
  expect(data.setInvoiceNumber(idOf(a.number), "E 0002-00000016", ADMIN).ok).toBe(true);
  expect(data.setInvoiceNumber(idOf(b.number), "e 0002-00000016", ADMIN)).toMatchObject({ ok: false, error: /otro pedido/ });
});
