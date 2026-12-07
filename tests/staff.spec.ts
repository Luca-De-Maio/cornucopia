// P03: usuarios, claves, PIN, bloqueo y sesiones (sin navegador).
import { expect, test } from "@playwright/test";
import { bagsOf, ensureBags } from "../src/lib/bags";
import { deliverBag, loadBag } from "../src/lib/delivery";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as data from "../src/lib/data";
import { db } from "../src/lib/db";
import * as logic from "../src/lib/logic";
import { SHARED_ADMIN as ADMIN, SYSTEM, transition } from "../src/lib/orders";
import { createStaff, login, revokeSession, sessionStaff, setStaffActive, staffActor } from "../src/lib/staff";

if (!process.env.DB_PATH?.includes("verdu-")) {
  process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "verdu-staff-")), "s.db");
}
const uniq = () => `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

test("FO-§6.8 permite crear usuarios con rol y entrar con clave, o con PIN el armador", () => {
  const u = uniq();
  const r = createStaff({ login: u, name: "Ana Prueba", role: "armador", password: "una-clave-larga", pin: "482913" }, ADMIN);
  expect(r.ok).toBe(true);
  expect(login(u, "una-clave-larga")).toMatchObject({ ok: true, staff: { role: "armador" } });
  expect(login(u.toUpperCase(), "482913")).toMatchObject({ ok: true });
  const row = db().prepare("SELECT pass_hash, pin_hash FROM staff WHERE login = ?").get(u) as { pass_hash: string; pin_hash: string };
  expect(row.pass_hash).toMatch(/^scrypt\$/);
  expect(row.pass_hash).not.toContain("una-clave-larga");
  expect(row.pin_hash).not.toContain("482913");
});

test("FO-§6.8 rechaza claves cortas, PIN inválido, PIN de admin y usuarios repetidos", () => {
  const u = uniq();
  expect(createStaff({ login: u, name: "Equis", role: "armador", password: "corta" }, ADMIN)).toMatchObject({ ok: false, error: /10 caracteres/ });
  expect(createStaff({ login: u, name: "Equis", role: "armador", password: "una-clave-larga", pin: "12ab56" }, ADMIN)).toMatchObject({ ok: false, error: /PIN/ });
  expect(createStaff({ login: u, name: "Equis", role: "admin", password: "una-clave-larga", pin: "123456" }, ADMIN)).toMatchObject({ ok: false, error: /sin PIN/ });
  expect(createStaff({ login: u, name: "Equis", role: "armador", password: "una-clave-larga" }, ADMIN).ok).toBe(true);
  expect(createStaff({ login: u, name: "Ye", role: "armador", password: "otra-clave-larga" }, ADMIN)).toMatchObject({ ok: false, error: /ya existe/ });
  expect(login(u, "una-clave-mala")).toMatchObject({ ok: false, error: "Usuario o clave incorrectos." });
  expect(login("no-existe-nadie", "lo-que-sea-largo")).toMatchObject({ ok: false, error: "Usuario o clave incorrectos." });
});

test("FO-§6.8 rechaza el sexto intento: bloqueo de 15 minutos aunque la clave sea buena", () => {
  const u = uniq();
  createStaff({ login: u, name: "Repa", role: "repartidor", password: "una-clave-larga", pin: "111222" }, ADMIN);
  const t0 = new Date("2026-12-03T10:00:00Z");
  for (let i = 0; i < 5; i++) expect(login(u, "000000", t0).ok).toBe(false);
  expect(login(u, "111222", new Date(t0.getTime() + 60_000))).toMatchObject({ ok: false, error: /15 minutos/ });
  expect(login(u, "111222", new Date(t0.getTime() + 16 * 60_000)).ok).toBe(true);
});

test("FO-§6.9 permite una sesión de 12 h guardando solo el hash del token", () => {
  const u = uniq();
  createStaff({ login: u, name: "Adm", role: "admin", password: "una-clave-larga" }, ADMIN);
  const t0 = new Date();
  const r = login(u, "una-clave-larga", t0);
  if (!r.ok) throw new Error(r.error);
  expect(r.token.length).toBeGreaterThanOrEqual(43);
  expect(sessionStaff(r.token, new Date(t0.getTime() + 11 * 3_600_000))?.login).toBe(u);
  const stored = db().prepare("SELECT id_hash FROM sessions WHERE staff_id = ?").all(r.staff.id) as { id_hash: string }[];
  expect(stored.some((s) => s.id_hash === r.token)).toBe(false);
});

test("FO-§6.9 rechaza sesiones vencidas, revocadas, de usuarios dados de baja o inventadas", () => {
  const u = uniq();
  const c = createStaff({ login: u, name: "Be", role: "repartidor", password: "una-clave-larga" }, ADMIN);
  if (!c.ok) throw new Error(c.error);
  const t0 = new Date();
  const a = login(u, "una-clave-larga", t0);
  const b = login(u, "una-clave-larga", t0);
  if (!a.ok || !b.ok) throw new Error("login");
  expect(sessionStaff(a.token, new Date(t0.getTime() + 13 * 3_600_000))).toBeNull();
  revokeSession(a.token);
  expect(sessionStaff(a.token, t0)).toBeNull();
  expect(sessionStaff(b.token, t0)).not.toBeNull();
  setStaffActive(c.id, false, ADMIN);
  expect(sessionStaff(b.token, t0)).toBeNull();
  expect(login(u, "una-clave-larga").ok).toBe(false);
  expect(sessionStaff("x".repeat(43))).toBeNull();
  expect(sessionStaff(undefined)).toBeNull();
});

test("FO-§6.10 permite a cada rol solo sus cambios de estado", () => {
  const papa = data.listProducts().find((p) => p.slug === "papa")!;
  const r = data.createOrder({
    name: "Roles", phone: `11 2222 ${Math.floor(Math.random() * 9000 + 1000)}`, address: "Gorriti 4500", zone: "Palermo",
    deliveryDate: logic.deliveryDates(new Date(), 1)[0], window: "15 a 17 h", payment: "transferencia", notes: "",
    items: [{ productId: papa.id, qty: 1 }],
  });
  if (!r.ok) throw new Error(r.error);
  const o = db().prepare("SELECT id, total, delivery_date FROM orders WHERE number = ?").get(r.number) as { id: number; total: number; delivery_date: string };
  const mk = (role: "armador" | "repartidor") => {
    const u = uniq();
    const c = createStaff({ login: u, name: role, role, password: "una-clave-larga" }, ADMIN);
    if (!c.ok) throw new Error(c.error);
    return staffActor({ id: c.id, login: u, name: role, role, active: 1 });
  };
  const armador = mk("armador");
  const repartidor = mk("repartidor");
  expect(transition(o.id, "pagado", armador, { amount: o.total })).toMatchObject({ ok: false, error: /permiso/ });
  expect(transition(o.id, "pagado", repartidor, { amount: o.total })).toMatchObject({ ok: false, error: /permiso/ });
  expect(transition(o.id, "pagado", ADMIN, { amount: o.total }).ok).toBe(true);
  expect(transition(o.id, "confirmado", SYSTEM).ok).toBe(true);
  expect(transition(o.id, "en_armado", repartidor)).toMatchObject({ ok: false, error: /permiso/ });
  expect(transition(o.id, "en_armado", armador).ok).toBe(true);
  expect(transition(o.id, "armado", armador)).toMatchObject({ ok: false, error: /permiso/ }); // lo cierra el sistema al cerrar las bolsas
  expect(transition(o.id, "armado", SYSTEM).ok).toBe(true);
  expect(transition(o.id, "en_reparto", armador)).toMatchObject({ ok: false, error: /permiso/ });
  // El repartidor no salta los scans (FO §4.3): sin bolsas cargadas no sale.
  expect(transition(o.id, "en_reparto", repartidor)).toMatchObject({ ok: false, error: /bolsas|cargar/ });
  ensureBags(o.id, SYSTEM);
  for (const b of bagsOf(o.id)) expect(loadBag(b.code, repartidor, o.delivery_date).ok).toBe(true);
  expect(deliverBag(bagsOf(o.id)[0].code, repartidor, o.delivery_date).ok).toBe(true);
  const ev = db().prepare("SELECT actor_id FROM order_events WHERE order_id = ? ORDER BY id").all(o.id) as { actor_id: string }[];
  expect(ev.at(-1)?.actor_id).toBe(repartidor.id);
});
