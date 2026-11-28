// P18: incidencias, historial del cliente y mensajes manuales de cada resolución (sin navegador).
import { expect, test } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ensureBags } from "../src/lib/bags";
import { customerHistory, fileClaim, openIncidents, recordRefund, requestWithdrawal, resolveClaim } from "../src/lib/claims";
import * as data from "../src/lib/data";
import { db } from "../src/lib/db";
import { deliverBag, failDelivery, loadBag } from "../src/lib/delivery";
import { deliveryDates } from "../src/lib/logic";
import { SHARED_ADMIN as ADMIN, SYSTEM, transition, type Actor } from "../src/lib/orders";
import { closeBag, resolveItem, startBag, stationItems } from "../src/lib/packing";
import { confirmManualPayment } from "../src/lib/payments";

if (!process.env.DB_PATH?.includes("verdu-")) {
  process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "verdu-inc-")), "i.db");
}
process.env.REVIEW_EVERY = "0";
const NOW = new Date("2032-06-07T15:00:00Z");
const DATE = deliveryDates(NOW, 1)[0];
const ARM: Actor = { kind: "staff", id: "staff:arm", role: "armador" };
const REP: Actor = { kind: "staff", id: "staff:rep", role: "repartidor" };
let n = Math.floor(Math.random() * 5000);
const prod = (slug: string) => data.listProducts().find((p) => p.slug === slug)!;

function toDoor(items: [string, number][], opts: { missing?: string; fail?: boolean } = {}) {
  const r = data.createOrder(
    { name: "Incidencia Test", phone: `11 6900 ${String(++n).padStart(4, "0")}`, address: "Gorriti 4500", zone: "Palermo", deliveryDate: DATE, window: "15 a 17 h",
      payment: "transferencia", notes: "", items: items.map(([s, q]) => ({ productId: prod(s).id, qty: q })) },
    NOW,
  );
  if (!r.ok) throw new Error(r.error);
  const id = data.getOrderByNumber(r.number)!;
  const total = (db().prepare("SELECT total FROM orders WHERE id = ?").get(id) as { total: number }).total;
  confirmManualPayment(id, total, `INC-${id}`, ADMIN, NOW);
  transition(id, "confirmado", SYSTEM, { now: NOW });
  const bags = ensureBags(id, SYSTEM);
  for (const b of bags) {
    startBag(b.id, ARM);
    for (const i of stationItems(b.id))
      resolveItem(b.id, i.item_id, i.name === opts.missing ? { kind: "falta", mode: "reintegrar" } : i.unit === "kg" ? { kind: "peso", kg: i.qty } : { kind: "ok" }, ARM);
    closeBag(b.id, ARM);
  }
  for (const b of bags) loadBag(b.code, REP, DATE);
  if (opts.fail) expect(failDelivery(id, "no había nadie", REP).ok).toBe(true);
  else expect(deliverBag(bags[0].code, REP, DATE).ok).toBe(true);
  const items2 = db().prepare("SELECT id, name, price FROM order_items WHERE order_id = ?").all(id) as { id: number; name: string; price: number }[];
  const customer = (db().prepare("SELECT customer_id FROM orders WHERE id = ?").get(id) as { customer_id: number }).customer_id;
  return { id, number: r.number, token: r.token, items: items2, customer };
}
const claimId = (code: string) => (db().prepare("SELECT id FROM claims WHERE code = ?").get(code) as { id: number }).id;
const notices = (orderId: number) => db().prepare("SELECT kind, body, status FROM notifications WHERE order_id = ? ORDER BY id").all(orderId) as { kind: string; body: string; status: string }[];

test("DEV-10 permite dejar listo el mensaje «te acreditamos $X por producto» al aprobar", () => {
  const o = toDoor([["banana", 1]]);
  const r = fileClaim(o.number, o.token, { itemId: o.items[0].id, kind: "calidad", qty: 1, reason: "estaban pasadas" });
  expect(r).toMatchObject({ ok: true, status: "aprobado" });
  const last = notices(o.id).at(-1)!;
  expect(last).toMatchObject({ kind: "credito", status: "pendiente" });
  expect(last.body).toContain(`por ${o.items[0].name}`);
});

test("DEV-10 rechaza duplicar el mensaje o mandar uno sin resolver el reclamo", () => {
  process.env.CLAIM_AUTO_MAX = "0";
  try {
    const o = toDoor([["palta-hass", 1]]);
    const r = fileClaim(o.number, o.token, { itemId: o.items[0].id, kind: "calidad", qty: 1, reason: "fea por dentro" });
    const before = notices(o.id).length;
    expect(r).toMatchObject({ ok: true, status: "abierto" });
    expect(notices(o.id).length).toBe(before);
    const id = claimId(r.ok ? r.code : "");
    expect(resolveClaim(id, { decision: "rechazar", note: "la foto muestra otro producto" }, ADMIN).ok).toBe(true);
    expect(resolveClaim(id, { decision: "rechazar", note: "la foto muestra otro producto" }, ADMIN).ok).toBe(false);
    const after = notices(o.id);
    expect(after.length).toBe(before + 1);
    expect(after.at(-1)).toMatchObject({ kind: "reclamo_rechazado" });
    expect(after.at(-1)!.body).toContain("la foto muestra otro producto");
  } finally {
    delete process.env.CLAIM_AUTO_MAX;
  }
});

test("DEV-08 permite ver el historial del cliente y las demás incidencias del día", () => {
  process.env.CLAIM_AUTO_MAX = "0";
  try {
    const o = toDoor([["palta-hass", 2], ["papa", 1]], { missing: "Papa" });
    const r = fileClaim(o.number, o.token, { itemId: o.items.find((i) => i.name.startsWith("Palta"))!.id, kind: "calidad", qty: 1, reason: "fea por dentro" });
    expect(r.ok).toBe(true);
    const h = customerHistory(o.customer);
    expect(h.delivered).toBe(1);
    expect(h.claims).toEqual([{ status: "abierto", n: 1, amount: prod("palta-hass").price }]);
    const f = toDoor([["papa", 1]], { fail: true });
    const inc = openIncidents();
    expect(inc.failed.map((x) => x.number)).toContain(f.number);
    expect(inc.failed.find((x) => x.number === f.number)?.reason).toBe("no había nadie");
    expect(inc.shortages.some((x) => x.number === o.number && x.name === "Papa")).toBe(true);
  } finally {
    delete process.env.CLAIM_AUTO_MAX;
  }
});

test("DEV-08 rechaza resolver sin ser admin y deja el arrepentimiento en su canal aparte", () => {
  process.env.CLAIM_AUTO_MAX = "0";
  try {
    const o = toDoor([["palta-hass", 1]]);
    const r = fileClaim(o.number, o.token, { itemId: o.items[0].id, kind: "calidad", qty: 1, reason: "fea por dentro" });
    const id = claimId(r.ok ? r.code : "");
    for (const who of [ARM, REP, SYSTEM]) expect(resolveClaim(id, { decision: "aprobar", resolution: "saldo" }, who)).toMatchObject({ ok: false, error: /admin/ });
    expect(recordRefund(id, { receiptRef: "TRF-123456" }, REP)).toMatchObject({ ok: false });
    // El arrepentimiento no tiene tope de calidad ni ventana de 24 h, y no se resuelve con estos botones.
    const w = requestWithdrawal({ number: o.number, phone: "11 0000 0000", reason: "me arrepentí" });
    expect(w.ok).toBe(true);
    const wid = claimId(w.ok ? w.code : "");
    expect(resolveClaim(wid, { decision: "aprobar", resolution: "saldo" }, ADMIN)).toMatchObject({ ok: false, error: /aparte/ });
  } finally {
    delete process.env.CLAIM_AUTO_MAX;
  }
});
