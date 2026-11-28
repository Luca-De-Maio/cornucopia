// Usuarios del back office, claves y sesiones (FO §6.8–§6.9). Sin cookies: eso está en auth.ts.
import crypto from "node:crypto";
import { db } from "./db";
import type { Actor } from "./orders";

export const ROLES = { admin: "Admin", armador: "Armador", repartidor: "Repartidor" } as const;
export type Role = keyof typeof ROLES;
export const SESSION_HOURS = 12;
export const MAX_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;
export const MIN_PASSWORD = 10;

export interface Staff {
  id: number;
  login: string;
  name: string;
  role: Role;
  active: number;
}

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 } as const;

/** Hash de clave o PIN: scrypt con sal propia. Formato scrypt$<sal>$<hash>, en base64url. */
export function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(secret, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${salt.toString("base64url")}$${h.toString("base64url")}`;
}

export function verifySecret(secret: string, stored: string | null): boolean {
  const parts = (stored ?? "").split("$");
  // Sin hash guardado igual se calcula uno, para que el tiempo de respuesta no delate si el usuario existe.
  const salt = parts.length === 3 ? Buffer.from(parts[1], "base64url") : Buffer.alloc(16);
  const expected = parts.length === 3 ? Buffer.from(parts[2], "base64url") : Buffer.alloc(SCRYPT.keylen);
  const got = crypto.scryptSync(secret, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return parts.length === 3 && got.length === expected.length && crypto.timingSafeEqual(got, expected);
}

const normLogin = (s: string) => s.trim().toLowerCase();
const iso = (d: Date) => d.toISOString();

export type StaffInput = { login: string; name: string; role: Role; password: string; pin?: string };

export function createStaff(input: StaffInput, actor: Actor): { ok: true; id: number } | { ok: false; error: string } {
  const login = normLogin(input.login);
  if (!/^[a-z0-9._-]{3,30}$/.test(login)) return { ok: false, error: "El usuario va en minúsculas, de 3 a 30 caracteres, sin espacios." };
  if (input.name.trim().length < 2) return { ok: false, error: "Falta el nombre." };
  if (!(input.role in ROLES)) return { ok: false, error: "Rol inválido." };
  if (input.password.length < MIN_PASSWORD) return { ok: false, error: `La clave tiene que tener al menos ${MIN_PASSWORD} caracteres.` };
  const pin = (input.pin ?? "").trim();
  if (pin && input.role === "admin") return { ok: false, error: "El admin entra solo con clave, sin PIN." };
  if (pin && !/^\d{6}$/.test(pin)) return { ok: false, error: "El PIN son 6 números." };
  const conn = db();
  return conn.transaction(() => {
    if (conn.prepare("SELECT 1 FROM staff WHERE login = ?").get(login)) return { ok: false as const, error: "Ese usuario ya existe." };
    const r = conn
      .prepare("INSERT INTO staff (login, name, role, pass_hash, pin_hash) VALUES (?,?,?,?,?)")
      .run(login, input.name.trim(), input.role, hashSecret(input.password), pin ? hashSecret(pin) : null);
    const id = Number(r.lastInsertRowid);
    conn
      .prepare("INSERT INTO audit_log (actor_kind, actor_id, entity, entity_id, action, after_json) VALUES (?,?,?,?,?,?)")
      .run(actor.kind, actor.id, "staff", String(id), "alta", JSON.stringify({ login, role: input.role, pin: !!pin }));
    return { ok: true as const, id };
  })();
}

export type LoginResult = { ok: true; token: string; staff: Staff; expiresAt: Date } | { ok: false; error: string };
const GENERIC = "Usuario o clave incorrectos.";

/** Valida usuario + clave (o PIN para armador y repartidor) y crea una sesión. Bloquea a los 5 intentos. */
export function login(loginRaw: string, secret: string, now = new Date()): LoginResult {
  const conn = db();
  const row = conn.prepare("SELECT * FROM staff WHERE login = ?").get(normLogin(loginRaw)) as
    | (Staff & { pass_hash: string; pin_hash: string | null; failed_attempts: number; locked_until: string | null })
    | undefined;
  if (!row) {
    verifySecret(secret, null);
    return { ok: false, error: GENERIC };
  }
  if (row.locked_until && row.locked_until > iso(now)) return { ok: false, error: `Demasiados intentos. Probá de nuevo en ${LOCK_MINUTES} minutos.` };
  const isPin = /^\d{6}$/.test(secret) && row.role !== "admin";
  const good = row.active === 1 && verifySecret(secret, isPin ? row.pin_hash : row.pass_hash);
  if (!good) {
    const attempts = row.failed_attempts + 1;
    const lock = attempts >= MAX_ATTEMPTS ? iso(new Date(now.getTime() + LOCK_MINUTES * 60_000)) : null;
    conn.prepare("UPDATE staff SET failed_attempts = ?, locked_until = ? WHERE id = ?").run(lock ? 0 : attempts, lock, row.id);
    return { ok: false, error: lock ? `Demasiados intentos. Probá de nuevo en ${LOCK_MINUTES} minutos.` : GENERIC };
  }
  conn.prepare("UPDATE staff SET failed_attempts = 0, locked_until = NULL WHERE id = ?").run(row.id);
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + SESSION_HOURS * 3_600_000);
  conn.prepare("INSERT INTO sessions (id_hash, staff_id, expires_at) VALUES (?,?,?)").run(sha(token), row.id, iso(expiresAt));
  return { ok: true, token, staff: { id: row.id, login: row.login, name: row.name, role: row.role, active: row.active }, expiresAt };
}

const sha = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

/** Usuario de una sesión válida: existe, no venció, no se revocó y el usuario sigue activo. */
export function sessionStaff(token: string | undefined, now = new Date()): Staff | null {
  if (!token || token.length < 40 || token.length > 64) return null;
  return (
    (db()
      .prepare(
        `SELECT s.id, s.login, s.name, s.role, s.active FROM sessions x JOIN staff s ON s.id = x.staff_id
         WHERE x.id_hash = ? AND x.revoked_at IS NULL AND x.expires_at > ? AND s.active = 1`,
      )
      .get(sha(token), iso(now)) as Staff | undefined) ?? null
  );
}

export function revokeSession(token: string | undefined): void {
  if (!token) return;
  db().prepare("UPDATE sessions SET revoked_at = datetime('now') WHERE id_hash = ? AND revoked_at IS NULL").run(sha(token));
}

/** Da de baja o reactiva un usuario. La baja revoca todas sus sesiones abiertas. */
export function setStaffActive(staffId: number, active: boolean, actor: Actor): void {
  const conn = db();
  conn.transaction(() => {
    conn.prepare("UPDATE staff SET active = ? WHERE id = ?").run(active ? 1 : 0, staffId);
    if (!active) conn.prepare("UPDATE sessions SET revoked_at = datetime('now') WHERE staff_id = ? AND revoked_at IS NULL").run(staffId);
    conn
      .prepare("INSERT INTO audit_log (actor_kind, actor_id, entity, entity_id, action) VALUES (?,?,?,?,?)")
      .run(actor.kind, actor.id, "staff", String(staffId), active ? "reactivar" : "baja");
  })();
}

export function listStaff(): (Staff & { has_pin: number; open_sessions: number })[] {
  return db()
    .prepare(
      `SELECT s.id, s.login, s.name, s.role, s.active, s.pin_hash IS NOT NULL AS has_pin,
        (SELECT COUNT(*) FROM sessions x WHERE x.staff_id = s.id AND x.revoked_at IS NULL AND x.expires_at > ?) AS open_sessions
       FROM staff s ORDER BY s.active DESC, s.role, s.login`,
    )
    .all(iso(new Date())) as (Staff & { has_pin: number; open_sessions: number })[];
}

/** El actor que queda en eventos y auditoría para un usuario del back office. */
export function staffActor(s: Staff): Actor {
  return { kind: "staff", id: `staff:${s.id}`, role: s.role };
}
