// Dirección verificada y zonas (RUT-01, RUT-02, FO §6.7). El proveedor real (USIG u otro) y los polígonos dependen de
// la decisión d06: hasta entonces no hay zonas cargadas y el checkout sigue con la lista de barrios.
// Al proveedor solo sale calle, altura y localidad; nunca piso, depto, nombre ni teléfono.
import { db } from "./db";
import type { Actor } from "./orders";

export type GeoStatus = "resuelta" | "ambigua" | "no_encontrada";
export interface GeoHit { status: GeoStatus; lat?: number; lng?: number }
export interface Geocoder { name: string; geocode(query: string): Promise<GeoHit> }

let current: Geocoder | null = null;
/** Para tests (fake) y para cuando se elija proveedor. Sin geocodificador, no se verifica. */
export function setGeocoder(g: Geocoder | null) {
  current = g;
}

/** Calle + altura (+ localidad), sin piso ni depto, en minúsculas y sin dobles espacios. */
export function normalizeAddress(raw: string, locality = "CABA"): string | null {
  let s = raw.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
  s = s.split(",")[0]; // lo que sigue a la coma es piso, depto o referencia
  // Calle (con letras) y la primera altura; lo que viene después (piso, depto, «3° B») se descarta.
  const m = /^([^\d]*[a-záéíóúüñ][^\d]*?)\s*(\d{1,5})\b/i.exec(s);
  if (!m) return null;
  const street = m[1].replace(/[^a-záéíóúüñ0-9 .]/gi, "").trim();
  if (street.length < 3) return null;
  return `${street} ${Number(m[2])}, ${locality.toLowerCase()}`;
}

export interface ZoneSet { version: string; zones: { name: string; polygon: [number, number][] }[] }
/** Polígonos de reparto: JSON en DELIVERY_ZONES (versión + zonas con [lng, lat]). Sin cargar → null. */
export function deliveryZones(): ZoneSet | null {
  const raw = process.env.DELIVERY_ZONES;
  if (!raw) return null;
  try {
    const z = JSON.parse(raw) as ZoneSet;
    if (!z.version || !Array.isArray(z.zones) || !z.zones.every((x) => x.name && Array.isArray(x.polygon) && x.polygon.length >= 3)) return null;
    return z;
  } catch {
    return null;
  }
}

/** Punto en polígono (ray casting). Coordenadas [lng, lat]. */
export function inPolygon(lng: number, lat: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function zoneAt(lng: number, lat: number, zs: ZoneSet): string | null {
  return zs.zones.find((z) => inPolygon(lng, lat, z.polygon))?.name ?? null;
}

export type AddressCheck =
  | { status: "sin_verificar" }
  | { status: "resuelta"; lat: number; lng: number; zone: string; query: string; source: string; version: string }
  | { status: "ambigua" | "fuera" | "sin_servicio"; query: string | null };

/**
 * Verifica una dirección: normaliza, usa la caché (una dirección igual no se vuelve a consultar) y ubica la zona.
 * Si no hay zonas o no hay geocodificador, no bloquea: queda «sin_verificar» para revisión manual.
 */
export async function checkAddress(address: string): Promise<AddressCheck> {
  const zs = deliveryZones();
  if (!zs || !current) return { status: "sin_verificar" };
  const query = normalizeAddress(address);
  if (!query) return { status: "ambigua", query: null };
  const conn = db();
  let hit = conn.prepare("SELECT status, lat, lng, source FROM geocode_cache WHERE query = ?").get(query) as
    | { status: GeoStatus; lat: number | null; lng: number | null; source: string }
    | undefined;
  if (!hit) {
    let r: GeoHit;
    try {
      r = await current.geocode(query);
    } catch {
      return { status: "sin_servicio", query }; // no se guarda: se reintenta la próxima vez
    }
    const ok = r.status === "resuelta" && Number.isFinite(r.lat) && Number.isFinite(r.lng);
    hit = { status: ok ? "resuelta" : r.status === "resuelta" ? "no_encontrada" : r.status, lat: ok ? r.lat! : null, lng: ok ? r.lng! : null, source: current.name };
    conn.prepare("INSERT OR IGNORE INTO geocode_cache (query, status, lat, lng, source) VALUES (?,?,?,?,?)").run(query, hit.status, hit.lat, hit.lng, hit.source);
  }
  if (hit.status !== "resuelta" || hit.lat === null || hit.lng === null) return { status: "ambigua", query };
  const zone = zoneAt(hit.lng, hit.lat, zs);
  if (!zone) return { status: "fuera", query };
  return { status: "resuelta", lat: hit.lat, lng: hit.lng, zone, query, source: hit.source, version: zs.version };
}

/** Guarda el resultado en el pedido (lo llama el checkout después de crear el pedido). */
export function recordGeo(orderId: number, c: AddressCheck) {
  if (c.status === "sin_verificar") return;
  db()
    .prepare("UPDATE orders SET geo_status = ?, geo_lat = ?, geo_lng = ?, geo_query = ?, geo_source = ?, geo_zone = ?, geo_zones_version = ?, geo_at = datetime('now') WHERE id = ?")
    .run(c.status, c.status === "resuelta" ? c.lat : null, c.status === "resuelta" ? c.lng : null, c.query, c.status === "resuelta" ? c.source : null,
      c.status === "resuelta" ? c.zone : null, c.status === "resuelta" ? c.version : null, orderId);
}

/** Distancia en metros (haversine). */
export function meters(a: [number, number], b: [number, number]): number {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad, dLng = (b[0] - a[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
/** El pin puede moverse hasta acá desde lo geocodificado (puerta, edificio en esquina) [supuesto]. */
export const PIN_MAX_METERS = 150;

/**
 * Confirmar el pin (cliente en el checkout o admin por WhatsApp). Tiene que estar cerca de lo geocodificado y dentro
 * de una zona vigente: una coordenada adulterada no confirma.
 */
export function confirmPin(orderId: number, lng: number, lat: number, actor: Actor): { ok: true } | { ok: false; error: string } {
  const zs = deliveryZones();
  if (!zs) return { ok: false, error: "Todavía no hay zonas cargadas." };
  if (![lng, lat].every(Number.isFinite)) return { ok: false, error: "Coordenada inválida." };
  const o = db().prepare("SELECT geo_status, geo_lat, geo_lng FROM orders WHERE id = ?").get(orderId) as { geo_status: string; geo_lat: number | null; geo_lng: number | null } | undefined;
  if (!o) return { ok: false, error: "El pedido no existe." };
  if (o.geo_lat === null || o.geo_lng === null || !["resuelta", "confirmada"].includes(o.geo_status)) return { ok: false, error: "La dirección no está resuelta." };
  if (meters([o.geo_lng, o.geo_lat], [lng, lat]) > PIN_MAX_METERS) return { ok: false, error: "El pin está demasiado lejos de la dirección." };
  const zone = zoneAt(lng, lat, zs);
  if (!zone) return { ok: false, error: "El pin quedó fuera de la zona de reparto." };
  db()
    .prepare("UPDATE orders SET geo_status = 'confirmada', geo_lat = ?, geo_lng = ?, geo_zone = ?, geo_zones_version = ?, pin_confirmed_at = datetime('now'), pin_confirmed_by = ? WHERE id = ?")
    .run(lat, lng, zone, zs.version, `${actor.kind}:${actor.id}`, orderId);
  return { ok: true };
}

/** Cambiar la dirección invalida el pin y la verificación: hay que volver a confirmar. */
export function changeAddress(orderId: number, address: string, actor: Actor): { ok: true } | { ok: false; error: string } {
  if (!(actor.kind === "staff" && actor.role === "admin")) return { ok: false, error: "Solo el admin cambia la dirección." };
  const a = address.trim();
  if (a.length < 5 || a.length > 200) return { ok: false, error: "Dirección inválida." };
  const r = db()
    .prepare(
      `UPDATE orders SET address = ?, geo_status = 'sin_verificar', geo_lat = NULL, geo_lng = NULL, geo_query = NULL, geo_zone = NULL,
       geo_zones_version = NULL, pin_confirmed_at = NULL, pin_confirmed_by = NULL WHERE id = ? AND status IN ('creado','pagado','confirmado')`,
    )
    .run(a, orderId);
  return r.changes ? { ok: true } : { ok: false, error: "Ya no se puede cambiar la dirección de este pedido." };
}
