// Estación de armado por bolsa (FO §4.2, ARM-01 modo pedido, ARM-03/04/05). Todo se valida contra la base:
// la bolsa sale del código, el ítem tiene que ser de esa bolsa (FO §6.12) y cada paso deja actor y hora.
import type { BagKind } from "./config";
import { db } from "./db";
import { saveWeights } from "./data";
import { audit, transition, type Actor } from "./orders";

/** Control de calidad por muestreo (ARM-03): 1 de cada N bolsas [supuesto]. */
export const reviewEvery = () => Number(process.env.REVIEW_EVERY ?? 5);
/** Las fotos dependen del almacenamiento privado (P11). Mientras no esté, la bolsa se cierra sin foto y queda anotado. */
export const PHOTOS_ENABLED = () => !!process.env.PHOTO_STORAGE;

export type Res = { ok: true } | { ok: false; error: string };

interface BagRow {
  id: number;
  order_id: number;
  code: string;
  letter: string;
  kind: BagKind;
  status: "abierta" | "cerrada";
  started_at: string | null;
  started_by: string | null;
  needs_review: number;
  reviewed_by: string | null;
}
const getBag = (bagId: number) => db().prepare("SELECT * FROM bags WHERE id = ?").get(bagId) as BagRow | undefined;
const familyIds = (rootId: number) =>
  (db().prepare("SELECT id FROM orders WHERE (id = ? OR parent_id = ?) AND status NOT IN ('cancelado','creado','pagado')").all(rootId, rootId) as { id: number }[]).map((r) => r.id);
const statusOf = (id: number) => (db().prepare("SELECT status FROM orders WHERE id = ?").get(id) as { status: string }).status;

function canPack(actor: Actor): boolean {
  return actor.kind === "staff" && (actor.role === "admin" || actor.role === "armador");
}

/** Escanear la bolsa: arranca el armado de la familia (confirmado → en_armado) y registra quién y cuándo. */
export function startBag(bagId: number, actor: Actor, now = new Date()): Res {
  if (!canPack(actor)) return { ok: false, error: "No tenés permiso para armar." };
  const conn = db();
  try {
    return conn.transaction((): Res => {
      const b = getBag(bagId);
      if (!b) return { ok: false, error: "La bolsa no existe." };
      if (b.status === "cerrada") return { ok: false, error: "La bolsa ya está cerrada." };
      for (const id of familyIds(b.order_id)) {
        if (statusOf(id) === "confirmado") {
          const r = transition(id, "en_armado", actor, { reason: `bolsa ${b.letter}`, now });
          if (!r.ok) throw new Error(r.error);
        }
      }
      if (!["en_armado"].includes(statusOf(b.order_id))) return { ok: false, error: "El pedido no está para armar." };
      if (!b.started_at) {
        const n = (conn.prepare("SELECT COUNT(*) AS n FROM bags WHERE started_at IS NOT NULL").get() as { n: number }).n + 1;
        conn
          .prepare("UPDATE bags SET started_at = ?, started_by = ?, needs_review = ? WHERE id = ?")
          .run(now.toISOString(), actor.id, reviewEvery() > 0 && n % reviewEvery() === 0 ? 1 : 0, b.id);
      }
      return { ok: true };
    })();
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export type ItemAction =
  | { kind: "peso"; kg: number }
  | { kind: "ok" }
  | { kind: "falta"; mode: "reintegrar" }
  | { kind: "falta"; mode: "reemplazar"; productId: number };

/** Resolver un ítem de la bolsa: peso real, ✓, o falta con reintegro o reemplazo. */
export function resolveItem(bagId: number, itemId: number, action: ItemAction, actor: Actor, now = new Date()): Res {
  if (!canPack(actor)) return { ok: false, error: "No tenés permiso para armar." };
  const conn = db();
  return conn.transaction((): Res => {
    const b = getBag(bagId);
    if (!b || !b.started_at) return { ok: false, error: "Escaneá la bolsa primero." };
    if (b.status === "cerrada") return { ok: false, error: "La bolsa ya está cerrada." };
    const bi = conn
      .prepare(
        `SELECT bi.qty, bi.state, i.unit, i.price, i.name, i.order_id, o.customer_id, o.substitution
         FROM bag_items bi JOIN order_items i ON i.id = bi.item_id JOIN orders o ON o.id = i.order_id WHERE bi.bag_id = ? AND bi.item_id = ?`,
      )
      .get(bagId, itemId) as { qty: number; state: string; unit: string; price: number; name: string; order_id: number; customer_id: number; substitution: string } | undefined;
    if (!bi) return { ok: false, error: "Ese producto no es de esta bolsa." };
    if (bi.state !== "pendiente") return { ok: false, error: "Ese producto ya está resuelto." };
    const set = (state: string, kg: number | null, note = "") =>
      conn
        .prepare("UPDATE bag_items SET state = ?, real_kg = ?, note = ?, resolved_by = ?, resolved_at = ? WHERE bag_id = ? AND item_id = ?")
        .run(state, kg, note, actor.id, now.toISOString(), bagId, itemId);
    if (action.kind === "peso") {
      if (bi.unit !== "kg") return { ok: false, error: "Este producto va por unidad: tocá ✓." };
      if (!Number.isFinite(action.kg) || action.kg <= 0 || action.kg > bi.qty * 3 + 0.5) return { ok: false, error: "Peso inválido." };
      set("listo", Math.round(action.kg * 1000) / 1000);
    } else if (action.kind === "ok") {
      if (bi.unit === "kg") return { ok: false, error: "Este producto se pesa." };
      set("listo", null);
    } else if (action.mode === "reintegrar") {
      // Se devuelve lo asignado a esta bolsa, una sola vez (op_key).
      const amount = Math.round(bi.price * bi.qty);
      conn
        .prepare("INSERT INTO credits (customer_id, order_id, amount, reason, actor_kind, actor_id, op_key) VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING")
        .run(bi.customer_id, bi.order_id, amount, `faltante: ${bi.name}`, actor.kind, actor.id, `falta:${bagId}:${itemId}`);
      set("falta", null, "reintegrado");
      audit(actor, "bolsa", bagId, "faltante", { item: itemId }, { reintegro: amount });
    } else {
      if (bi.substitution !== "reemplazar") return { ok: false, error: "El cliente eligió que no reemplacemos: reintegrá." };
      const p = conn.prepare("SELECT id, name FROM products WHERE id = ? AND active = 1").get(action.productId) as { id: number; name: string } | undefined;
      if (!p) return { ok: false, error: "Elegí un reemplazo disponible." };
      // Reemplazo sin recargo (propuesta d09). La sugerencia del armador queda aceptada por él (SUG-02).
      conn
        .prepare("INSERT INTO suggestions (kind, entity, entity_id, suggested_json, accepted_json, accepted_by, accepted_at) VALUES ('reemplazo','bag_item',?,?,?,?,?)")
        .run(`${bagId}:${itemId}`, JSON.stringify({ falta: bi.name }), JSON.stringify({ reemplazo: p.name, productId: p.id }), actor.id, now.toISOString());
      set("reemplazado", null, `por ${p.name}`);
      audit(actor, "bolsa", bagId, "reemplazo", { item: itemId, producto: bi.name }, { producto: p.name });
    }
    return { ok: true };
  })();
}

/** Control ajeno (ARM-03): otra persona, no la que armó. */
export function reviewBag(bagId: number, actor: Actor, now = new Date()): Res {
  if (!canPack(actor)) return { ok: false, error: "No tenés permiso." };
  const b = getBag(bagId);
  if (!b) return { ok: false, error: "La bolsa no existe." };
  if (!b.needs_review) return { ok: false, error: "Esta bolsa no está en el muestreo." };
  if (b.started_by === actor.id) return { ok: false, error: "El control lo hace otra persona, no la que armó." };
  db().prepare("UPDATE bags SET reviewed_by = ?, reviewed_at = ? WHERE id = ? AND reviewed_by IS NULL").run(actor.id, now.toISOString(), bagId);
  return { ok: true };
}

/**
 * Cerrar la bolsa: sin pendientes, con el control si tocó y con foto si hay almacenamiento. Al cerrar la última de
 * la familia, cada pedido pasa a «armado» con su ajuste de peso, calculado una sola vez.
 */
export function closeBag(bagId: number, actor: Actor, opts: { photoKey?: string; now?: Date } = {}): Res {
  if (!canPack(actor)) return { ok: false, error: "No tenés permiso para armar." };
  const now = opts.now ?? new Date();
  const conn = db();
  try {
    return conn.transaction((): Res => {
      const b = getBag(bagId);
      if (!b || !b.started_at) return { ok: false, error: "Escaneá la bolsa primero." };
      if (b.status === "cerrada") return { ok: false, error: "La bolsa ya está cerrada." };
      const pending = (conn.prepare("SELECT COUNT(*) AS n FROM bag_items WHERE bag_id = ? AND state = 'pendiente'").get(bagId) as { n: number }).n;
      if (pending) return { ok: false, error: `Faltan ${pending} producto(s) por resolver.` };
      if (b.needs_review && !b.reviewed_by) return { ok: false, error: "Esta bolsa la tiene que controlar otra persona antes de cerrar." };
      if (PHOTOS_ENABLED() && !opts.photoKey) return { ok: false, error: "Falta la foto de la bolsa abierta." };
      conn
        .prepare("UPDATE bags SET status = 'cerrada', closed_at = ?, closed_by = ?, photo_key = ? WHERE id = ?")
        .run(now.toISOString(), actor.id, opts.photoKey ?? null, bagId);
      const open = (conn.prepare("SELECT COUNT(*) AS n FROM bags WHERE order_id = ? AND status = 'abierta'").get(b.order_id) as { n: number }).n;
      if (open === 0) finishFamily(b.order_id, actor);
      return { ok: true };
    })();
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Pesos reales por ítem sumando sus partes; lo que faltó cuenta como pedido (ya se reintegró aparte, no dos veces). */
function finishFamily(rootId: number, actor: Actor) {
  const conn = db();
  for (const orderId of familyIds(rootId)) {
    if (statusOf(orderId) !== "en_armado") continue;
    const parts = conn
      .prepare(
        `SELECT bi.item_id, bi.qty, bi.state, bi.real_kg, i.unit FROM bag_items bi JOIN order_items i ON i.id = bi.item_id
         JOIN bags b ON b.id = bi.bag_id WHERE i.order_id = ? AND b.order_id = ?`,
      )
      .all(orderId, rootId) as { item_id: number; qty: number; state: string; real_kg: number | null; unit: string }[];
    const weights: Record<number, number | null> = {};
    for (const p of parts) {
      if (p.unit !== "kg") continue;
      const got = p.state === "listo" && p.real_kg !== null ? p.real_kg : p.qty;
      weights[p.item_id] = Math.round(((weights[p.item_id] ?? 0) + got) * 1000) / 1000;
    }
    saveWeights(orderId, weights, actor);
  }
}

export interface StationItem {
  item_id: number;
  name: string;
  unit: "kg" | "unidad" | "maple";
  qty: number;
  state: string;
  real_kg: number | null;
  note: string;
}
export function stationItems(bagId: number): StationItem[] {
  return db()
    .prepare(
      `SELECT bi.item_id, i.name, i.unit, bi.qty, bi.state, bi.real_kg, COALESCE(bi.note,'') AS note
       FROM bag_items bi JOIN order_items i ON i.id = bi.item_id JOIN products p ON p.id = i.product_id
       WHERE bi.bag_id = ? ORDER BY p.pick_order, i.id`,
    )
    .all(bagId) as StationItem[];
}
