// Bolsas persistidas (FO §2–§3, SUG-01/02, ARM-02). El sistema sugiere el reparto; el armador lo acepta o lo corrige.
import crypto from "node:crypto";
import { BAG_MODEL, CONTAINERS, type BagKind } from "./config";
import { db } from "./db";
import { planBags, type BagLine } from "./logic";
import { audit, type Actor } from "./orders";

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // sin I, L, O ni U
const FAMILY_STATES = "('confirmado','en_armado','armado','en_reparto','entregado','fallido','reprogramado')";

export function newBagCode(): string {
  return [...crypto.randomBytes(6)].map((b) => CROCKFORD[b % 32]).join("");
}
/** Lo que tipea una persona: sin guion, mayúsculas, y las letras confusas mapeadas (O→0, I/L→1). */
export function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
}
export const showCode = (c: string) => `${c.slice(0, 4)}-${c.slice(4)}`;

export interface Bag {
  id: number;
  order_id: number;
  code: string;
  letter: string;
  kind: BagKind;
  status: string;
  model: string;
}
export interface BagItem {
  bag_id: number;
  item_id: number;
  qty: number;
  name: string;
  unit: "kg" | "unidad" | "maple";
  pick_order: number;
  storage: string;
  order_number: string;
}

/** Ítems de la familia (pedido original + agregados ya confirmados), con lo que hace falta para repartir. */
function familyLines(rootId: number): (BagLine & { shape: string })[] {
  const rows = db()
    .prepare(
      `SELECT i.id, i.qty, i.unit, i.storage, p.step, p.est_kg, p.liters_per_kg, p.crush, p.pick_order, p.slug, p.shape_version
       FROM order_items i JOIN orders o ON o.id = i.order_id JOIN products p ON p.id = i.product_id
       WHERE (o.id = ? OR o.parent_id = ?) AND o.status IN ${FAMILY_STATES}`,
    )
    .all(rootId, rootId) as { id: number; qty: number; unit: "kg" | "unidad" | "maple"; storage: string; step: number; est_kg: number; liters_per_kg: number; crush: 1 | 2 | 3; pick_order: number; slug: string; shape_version: number }[];
  return rows.map((r) => ({
    itemId: r.id,
    qty: r.qty,
    unit: r.unit,
    step: r.step,
    kgPerUnit: r.unit === "kg" ? 1 : r.est_kg,
    litersPerKg: r.liters_per_kg,
    crush: r.crush,
    cold: r.storage === "frio",
    egg: r.unit === "maple",
    pick: r.pick_order,
    shape: `${r.slug}@${r.shape_version}`,
  }));
}

const rootOf = (orderId: number) =>
  (db().prepare("SELECT COALESCE(parent_id, id) AS r FROM orders WHERE id = ?").get(orderId) as { r: number } | undefined)?.r ?? null;

function insertBag(rootId: number, kind: BagKind, letter: string, actor: Actor): number {
  const conn = db();
  for (let tries = 0; tries < 5; tries++) {
    try {
      return Number(
        conn
          .prepare("INSERT INTO bags (order_id, code, letter, kind, status, model, created_by) VALUES (?,?,?,?,'abierta',?,?)")
          .run(rootId, newBagCode(), letter, kind, BAG_MODEL, actor.id).lastInsertRowid,
      );
    } catch (e) {
      if (!String(e).includes("bags.code")) throw e; // choque de código: se reintenta con otro
    }
  }
  throw new Error("No se pudo generar un código de bolsa único");
}

const nextLetter = (rootId: number) => {
  const n = (db().prepare("SELECT COUNT(*) AS n FROM bags WHERE order_id = ?").get(rootId) as { n: number }).n;
  return String.fromCharCode(65 + n);
};
const counts = (rootId: number) => {
  const rows = db().prepare("SELECT kind, COUNT(*) AS n FROM bags WHERE order_id = ? GROUP BY kind").all(rootId) as { kind: BagKind; n: number }[];
  return { ambiente: rows.find((r) => r.kind === "ambiente")?.n ?? 0, frio: rows.find((r) => r.kind === "frio")?.n ?? 0 };
};

/**
 * Crea las bolsas de una familia una sola vez (idempotente). Si después aparece un ítem sin bolsa (un agregado
 * confirmado más tarde), lo suma a la última bolsa de su tipo, o abre una. Nunca se pierde un ítem.
 */
export function ensureBags(orderId: number, actor: Actor): Bag[] {
  const rootId = rootOf(orderId);
  if (rootId === null) return [];
  const conn = db();
  return conn.transaction(() => {
    const lines = familyLines(rootId);
    const existing = conn.prepare("SELECT * FROM bags WHERE order_id = ? ORDER BY letter").all(rootId) as Bag[];
    const insItem = conn.prepare("INSERT INTO bag_items (bag_id, item_id, qty) VALUES (?,?,?)");
    if (!existing.length) {
      if (!lines.length) return [];
      const plan = planBags(lines);
      plan.forEach((b, i) => {
        const bagId = insertBag(rootId, b.kind, String.fromCharCode(65 + i), actor);
        for (const it of b.items) insItem.run(bagId, it.itemId, it.qty);
      });
      const suggested = { ambiente: plan.filter((b) => b.kind === "ambiente").length, frio: plan.filter((b) => b.kind === "frio").length };
      conn
        .prepare("INSERT INTO suggestions (kind, entity, entity_id, suggested_json, model, inputs_json) VALUES ('bolsas','order',?,?,?,?)")
        .run(String(rootId), JSON.stringify(suggested), BAG_MODEL, JSON.stringify([...new Set(lines.map((l) => l.shape))].sort()));
    } else {
      const assigned = new Set((conn.prepare("SELECT bi.item_id FROM bag_items bi JOIN bags b ON b.id = bi.bag_id WHERE b.order_id = ?").all(rootId) as { item_id: number }[]).map((r) => r.item_id));
      for (const l of lines.filter((x) => !assigned.has(x.itemId))) {
        const kind: BagKind = l.cold ? "frio" : "ambiente";
        const last = (conn.prepare("SELECT id FROM bags WHERE order_id = ? AND kind = ? ORDER BY letter DESC LIMIT 1").get(rootId, kind) as { id: number } | undefined)?.id;
        insItem.run(last ?? insertBag(rootId, kind, nextLetter(rootId), actor), l.itemId, l.qty);
      }
    }
    return conn.prepare("SELECT * FROM bags WHERE order_id = ? ORDER BY letter").all(rootId) as Bag[];
  })();
}

export function bagsOf(orderId: number): Bag[] {
  const rootId = rootOf(orderId);
  return rootId === null ? [] : (db().prepare("SELECT * FROM bags WHERE order_id = ? ORDER BY letter").all(rootId) as Bag[]);
}

/** Contenido de una bolsa en orden de recolección (ARM-02). Sin precios. */
export function bagItems(bagId: number): BagItem[] {
  return db()
    .prepare(
      `SELECT bi.bag_id, bi.item_id, bi.qty, i.name, i.unit, i.storage, p.pick_order, o.number AS order_number
       FROM bag_items bi JOIN order_items i ON i.id = bi.item_id JOIN products p ON p.id = i.product_id JOIN orders o ON o.id = i.order_id
       WHERE bi.bag_id = ? ORDER BY p.pick_order, i.id`,
    )
    .all(bagId) as BagItem[];
}

export function bagByCode(raw: string): (Bag & { number: string; route_order: number | null; zone: string; delivery_window: string; delivery_date: string; status_order: string }) | null {
  const code = normalizeCode(raw);
  if (!/^[0-9A-HJKMNP-TV-Z]{6}$/.test(code)) return null;
  return (
    (db()
      .prepare(
        `SELECT b.*, o.number, o.route_order, o.zone, o.delivery_window, o.delivery_date, o.status AS status_order
         FROM bags b JOIN orders o ON o.id = b.order_id WHERE b.code = ?`,
      )
      .get(code) as never) ?? null
  );
}

/** «Abrir otra bolsa»: queda registrado como corrección del modelo. */
export function addBag(orderId: number, kind: BagKind, actor: Actor): Bag {
  const rootId = rootOf(orderId)!;
  const conn = db();
  return conn.transaction(() => {
    const id = insertBag(rootId, kind, nextLetter(rootId), actor);
    audit(actor, "bolsas", rootId, "abrir otra bolsa", null, { kind });
    return conn.prepare("SELECT * FROM bags WHERE id = ?").get(id) as Bag;
  })();
}

/** Quitar una bolsa: su contenido pasa a otra del mismo tipo. No se pierde nada. */
export function removeBag(bagId: number, actor: Actor): { ok: true } | { ok: false; error: string } {
  const conn = db();
  return conn.transaction(() => {
    const b = conn.prepare("SELECT * FROM bags WHERE id = ?").get(bagId) as Bag | undefined;
    if (!b) return { ok: false as const, error: "La bolsa no existe." };
    if (b.status === "cerrada") return { ok: false as const, error: "Una bolsa cerrada no se quita." };
    const resolved = (conn.prepare("SELECT COUNT(*) AS n FROM bag_items WHERE bag_id = ? AND state != 'pendiente'").get(b.id) as { n: number }).n;
    if (resolved) return { ok: false as const, error: "Esta bolsa ya tiene productos armados: no se puede quitar." };
    const other = conn.prepare("SELECT id FROM bags WHERE order_id = ? AND kind = ? AND id != ? AND status = 'abierta' ORDER BY letter LIMIT 1").get(b.order_id, b.kind, b.id) as { id: number } | undefined;
    if (!other) return { ok: false as const, error: `Es la única bolsa de ${CONTAINERS[b.kind].label.toLowerCase()}.` };
    for (const it of conn.prepare("SELECT item_id, qty FROM bag_items WHERE bag_id = ?").all(b.id) as { item_id: number; qty: number }[]) {
      const prev = conn.prepare("SELECT qty, state FROM bag_items WHERE bag_id = ? AND item_id = ?").get(other.id, it.item_id) as { qty: number; state: string } | undefined;
      if (prev && prev.state !== "pendiente") throw new Error("La otra bolsa ya armó ese producto: no se puede quitar esta.");
      if (prev) conn.prepare("UPDATE bag_items SET qty = ? WHERE bag_id = ? AND item_id = ?").run(Math.round((prev.qty + it.qty) * 1000) / 1000, other.id, it.item_id);
      else conn.prepare("INSERT INTO bag_items (bag_id, item_id, qty) VALUES (?,?,?)").run(other.id, it.item_id, it.qty);
    }
    conn.prepare("DELETE FROM bag_items WHERE bag_id = ?").run(b.id);
    conn.prepare("DELETE FROM bags WHERE id = ?").run(b.id);
    // Las letras quedan correlativas (A, B, C…), así la etiqueta reimpresa no salta letras.
    const rest = conn.prepare("SELECT id FROM bags WHERE order_id = ? ORDER BY letter").all(b.order_id) as { id: number }[];
    rest.forEach((r, i) => conn.prepare("UPDATE bags SET letter = ? WHERE id = ?").run(`_${i}`, r.id));
    rest.forEach((r, i) => conn.prepare("UPDATE bags SET letter = ? WHERE id = ?").run(String.fromCharCode(65 + i), r.id));
    audit(actor, "bolsas", b.order_id, "quitar bolsa", { letter: b.letter, kind: b.kind }, null);
    return { ok: true as const };
  })();
}

/** SUG-02: se guarda lo aceptado aunque sea igual a lo sugerido. */
export function acceptBags(orderId: number, actor: Actor): { suggested: Record<BagKind, number>; accepted: Record<BagKind, number> } | null {
  const rootId = rootOf(orderId);
  if (rootId === null) return null;
  const conn = db();
  return conn.transaction(() => {
    const s = conn.prepare("SELECT id, suggested_json FROM suggestions WHERE kind = 'bolsas' AND entity = 'order' AND entity_id = ? ORDER BY id DESC LIMIT 1").get(String(rootId)) as
      | { id: number; suggested_json: string }
      | undefined;
    if (!s) return null;
    const accepted = counts(rootId);
    conn.prepare("UPDATE suggestions SET accepted_json = ?, accepted_by = ?, accepted_at = datetime('now') WHERE id = ?").run(JSON.stringify(accepted), actor.id, s.id);
    return { suggested: JSON.parse(s.suggested_json), accepted };
  })();
}

export function bagSuggestion(orderId: number) {
  const rootId = rootOf(orderId);
  return (db().prepare("SELECT suggested_json, accepted_json, accepted_by FROM suggestions WHERE kind = 'bolsas' AND entity = 'order' AND entity_id = ? ORDER BY id DESC LIMIT 1").get(String(rootId)) as
    | { suggested_json: string; accepted_json: string | null; accepted_by: string | null }
    | undefined) ?? null;
}
