// Carga y entrega por scans (FO §4.3, RUT-10, RUT-11). El estado sale de los scans; no se guarda ubicación (DIF-02).
// Sin conexión no se afirma nada: cada scan vale recién cuando el servidor lo confirma.
import { bagByCode } from "./bags";
import { db } from "./db";
import { listOrders } from "./data";
import { transition, type Actor } from "./orders";
import { PHOTOS_ENABLED } from "./packing";

export type Res = { ok: true; message: string } | { ok: false; error: string };
const canDrive = (a: Actor) => a.kind === "staff" && (a.role === "admin" || a.role === "repartidor");

/**
 * Escanear una bolsa al subirla al auto. Repetir no duplica. Con todas las bolsas del pedido cargadas, el pedido
 * (y sus agregados) pasan a en_reparto. Si falta alguna, lo dice: «Parada 14: falta la bolsa B de 2».
 */
export function loadBag(code: string, actor: Actor, today: string, opts: { manual?: boolean } = {}): Res {
  if (!canDrive(actor)) return { ok: false, error: "No tenés permiso para cargar." };
  const bag = bagByCode(code);
  if (!bag) return { ok: false, error: "No existe una bolsa con ese código." };
  if (bag.delivery_date !== today) return { ok: false, error: "Esa bolsa no es del reparto de hoy." };
  if (bag.status_order !== "armado") return { ok: false, error: bag.status_order === "en_reparto" ? "Ese pedido ya está cargado." : "Ese pedido no está armado." };
  const conn = db();
  try {
    return conn.transaction((): Res => {
      conn.prepare("INSERT OR IGNORE INTO bag_scans (bag_id, kind, actor_id, manual) VALUES (?, 'carga', ?, ?)").run(bag.id, actor.id, opts.manual ? 1 : 0);
      const all = conn
        .prepare("SELECT b.letter, EXISTS (SELECT 1 FROM bag_scans s WHERE s.bag_id = b.id AND s.kind = 'carga') AS loaded FROM bags b WHERE b.order_id = ? ORDER BY b.letter")
        .all(bag.order_id) as { letter: string; loaded: number }[];
      const missing = all.filter((b) => !b.loaded).map((b) => b.letter);
      const stop = bag.route_order ? `Parada ${bag.route_order}` : bag.number;
      if (missing.length) return { ok: true, message: `${stop}: falta la bolsa ${missing.join(", ")} de ${all.length}.` };
      const r = transition(bag.order_id, "en_reparto", actor, { reason: opts.manual ? "carga con código tipeado" : "bolsas escaneadas" });
      if (!r.ok) throw new Error(r.error);
      return { ok: true, message: `${stop}: completo, ${all.length} bolsa(s).` };
    })();
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Entrega: escanear cualquier bolsa del pedido en la puerta (+ foto cuando exista P11) → entregado. */
export function deliverBag(code: string, actor: Actor, today: string, opts: { photoKey?: string; manual?: boolean } = {}): Res {
  if (!canDrive(actor)) return { ok: false, error: "No tenés permiso para entregar." };
  const bag = bagByCode(code);
  if (!bag) return { ok: false, error: "No existe una bolsa con ese código." };
  if (bag.delivery_date !== today) return { ok: false, error: "Esa bolsa no es del reparto de hoy." };
  if (bag.status_order !== "en_reparto") return { ok: false, error: "Ese pedido no está en camino." };
  if (PHOTOS_ENABLED() && !opts.photoKey) return { ok: false, error: "Falta la foto en la puerta." };
  const conn = db();
  try {
    return conn.transaction((): Res => {
      conn.prepare("INSERT OR IGNORE INTO bag_scans (bag_id, kind, actor_id, manual) VALUES (?, 'entrega', ?, ?)").run(bag.id, actor.id, opts.manual ? 1 : 0);
      const r = transition(bag.order_id, "entregado", actor, { reason: opts.manual ? "entrega con código tipeado" : "bolsa escaneada en la puerta" });
      if (!r.ok) throw new Error(r.error);
      conn
        .prepare("INSERT INTO delivery_attempts (order_id, outcome, photo_key, actor_id) VALUES (?, 'entregado', ?, ?)")
        .run(bag.order_id, opts.photoKey ?? null, actor.id);
      return { ok: true, message: `${bag.number} entregado.` };
    })();
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Falló la entrega: motivo obligatorio; la mercadería vuelve y queda en Incidencias. */
export function failDelivery(orderId: number, reason: string, actor: Actor): Res {
  if (!canDrive(actor)) return { ok: false, error: "No tenés permiso." };
  const conn = db();
  try {
    return conn.transaction((): Res => {
      const r = transition(orderId, "fallido", actor, { reason });
      if (!r.ok) throw new Error(r.error);
      conn.prepare("INSERT INTO delivery_attempts (order_id, outcome, reason, actor_id) VALUES (?, 'fallido', ?, ?)").run(orderId, reason.trim().slice(0, 300), actor.id);
      return { ok: true, message: "Quedó como fallido." };
    })();
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/**
 * Reprogramar un fallido: solo admin, con motivo, referido al intento que falló. A qué fecha vuelve y si cobra
 * envío otra vez está pendiente de decisión; hoy queda «reprogramado» para gestionarlo a mano.
 */
export function reschedule(orderId: number, reason: string, actor: Actor): Res {
  const prev = db().prepare("SELECT id FROM delivery_attempts WHERE order_id = ? AND outcome = 'fallido' ORDER BY id DESC LIMIT 1").get(orderId) as { id: number } | undefined;
  if (!prev) return { ok: false, error: "No hay un intento fallido para reprogramar." };
  const r = transition(orderId, "reprogramado", actor, { reason: `${reason} (intento #${prev.id})` });
  return r.ok ? { ok: true, message: "Reprogramado." } : { ok: false, error: r.error };
}

export interface Stop {
  id: number;
  number: string;
  route_order: number | null;
  address: string;
  zone: string;
  window: string;
  notes: string;
  status: string;
  bags: number;
  loaded: number;
  /** Solo mientras el pedido está en la ruta del día y no se entregó (RUT-11). */
  phone: string | null;
  /** Navegar: solo coordenadas si hay; si no, la dirección. Nunca nombre ni teléfono. */
  nav: string;
}

/** Paradas del repartidor para una fecha. El teléfono aparece solo el día del reparto y hasta entregar. */
export function driverStops(date: string, today: string): Stop[] {
  const conn = db();
  const all = listOrders(date, false).filter((o) => !o.parent_id && ["armado", "en_reparto", "entregado", "fallido"].includes(o.status));
  return all
    .map((o) => {
      const b = conn
        .prepare("SELECT COUNT(*) AS n, SUM(EXISTS (SELECT 1 FROM bag_scans s WHERE s.bag_id = b.id AND s.kind = 'carga')) AS l FROM bags b WHERE b.order_id = ?")
        .get(o.id) as { n: number; l: number | null };
      const g = conn.prepare("SELECT geo_lat, geo_lng, geo_status FROM orders WHERE id = ?").get(o.id) as { geo_lat: number | null; geo_lng: number | null; geo_status: string };
      const where = g.geo_lat !== null && g.geo_lng !== null && g.geo_status === "confirmada" ? `${g.geo_lat},${g.geo_lng}` : `${o.address.split(",")[0]}, ${o.zone}, CABA`;
      return {
        id: o.id, number: o.number, route_order: o.route_order, address: o.address, zone: o.zone, window: o.delivery_window, notes: o.notes, status: o.status,
        bags: b.n, loaded: b.l ?? 0,
        phone: date === today && ["armado", "en_reparto"].includes(o.status) ? o.phone : null,
        nav: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(where)}`,
      };
    })
    .sort((a, b) => (a.route_order ?? 999) - (b.route_order ?? 999) || a.window.localeCompare(b.window));
}
