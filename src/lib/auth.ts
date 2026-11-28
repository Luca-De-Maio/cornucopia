// Sesión del back office en una cookie (FO §6.8–§6.10). La lógica de usuarios está en staff.ts.
// La cookie guarda un token aleatorio; la base guarda solo su hash. Logout y baja de usuario revocan la sesión.
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { db } from "./db";
import type { Actor } from "./orders";
import { createStaff, login as staffLogin, MIN_PASSWORD, revokeSession, SESSION_HOURS, sessionStaff, staffActor, type Role, type Staff } from "./staff";

const COOKIE = "verdu_session";
const OLD_COOKIE = "verdu_admin";

/**
 * Primer arranque: si no hay ningún usuario, crea el admin «admin» con ADMIN_PASSWORD.
 * En producción la clave es obligatoria y larga; fuera de producción, sin variable, usa «verdu-local».
 */
function bootstrap(): void {
  const n = (db().prepare("SELECT COUNT(*) AS n FROM staff").get() as { n: number }).n;
  if (n > 0) return;
  const p = process.env.ADMIN_PASSWORD ?? (process.env.NODE_ENV === "production" ? "" : "verdu-local-dev");
  if (process.env.NODE_ENV === "production" && p.length < MIN_PASSWORD) throw new Error("Falta ADMIN_PASSWORD (mínimo 10 caracteres)");
  const r = createStaff({ login: "admin", name: "Admin", role: "admin", password: p }, { kind: "sistema", id: "bootstrap" });
  if (!r.ok) throw new Error(`No se pudo crear el admin inicial: ${r.error}`);
}

export async function currentStaff(): Promise<Staff | null> {
  return sessionStaff((await cookies()).get(COOKIE)?.value);
}

/** Primera línea de toda página y acción del back office. Sin sesión → login; rol equivocado → 404. */
export async function requireRole(...roles: Role[]): Promise<{ staff: Staff; actor: Actor }> {
  const staff = await currentStaff();
  if (!staff) redirect("/admin/login");
  if (!roles.includes(staff.role)) notFound();
  return { staff, actor: staffActor(staff) };
}

export async function requireAdmin() {
  return requireRole("admin");
}

export async function login(user: string, secret: string): Promise<{ ok: true; role: Role } | { ok: false; error: string }> {
  bootstrap();
  const r = staffLogin(user, secret);
  if (!r.ok) return r;
  const jar = await cookies();
  jar.delete(OLD_COOKIE);
  jar.set(COOKIE, r.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_HOURS * 3600,
  });
  return { ok: true, role: r.staff.role };
}

export async function logout(): Promise<void> {
  const jar = await cookies();
  revokeSession(jar.get(COOKIE)?.value);
  jar.delete(COOKIE);
}

/** Página de inicio según el rol. */
export function homeFor(role: Role): string {
  return role === "armador" ? "/admin/armado" : role === "repartidor" ? "/admin/ruta" : "/admin";
}
