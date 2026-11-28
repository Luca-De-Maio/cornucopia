// Métricas del cierre del día (FO §7.2), de reclamos (DEV-09) y de sugerencias (SUG-03).
// Cada métrica guarda numerador y denominador. Si falta el dato o el denominador es 0, el valor es null («sin datos»):
// nunca se completa con un supuesto. Los pedidos se cuentan por familia (original + agregados = 1 pedido).
import { db } from "./db";
import type { Actor } from "./orders";

export interface Metric {
  key: string;
  label: string;
  value: number | null;
  unit: "min" | "%" | "bolsas" | "kg" | "$" | "$/kg";
  num: number | null;
  den: number | null;
  target?: string;
  note?: string;
}
const ratio = (num: number, den: number) => (den > 0 ? num / den : null);
const r1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);
const ms = (s: string) => new Date(`${s.replace(" ", "T")}${/Z|[+-]\d\d:?\d\d$/.test(s) ? "" : "Z"}`).getTime();

/** Familias del día que llegaron a armarse (o más allá). */
function roots(date: string) {
  return db()
    .prepare(
      `SELECT id, number, subtotal, adjustment, status, delivery_window, delivered_at FROM orders
       WHERE delivery_date = ? AND parent_id IS NULL AND status IN ('armado','en_reparto','entregado','fallido','reprogramado')`,
    )
    .all(date) as { id: number; number: string; subtotal: number; adjustment: number; status: string; delivery_window: string; delivered_at: string | null }[];
}

/** Fin de la ventana «15 a 17 h» → 17. */
const windowEnd = (w: string) => Number(/a\s*(\d{1,2})/.exec(w)?.[1] ?? NaN);
/** Hora en Argentina (UTC-3 fijo) con fracción. */
const hourAR = (s: string) => {
  const d = new Date(ms(s) - 3 * 3_600_000);
  return d.getUTCHours() + d.getUTCMinutes() / 60;
};

export function dayMetrics(date: string): Metric[] {
  const conn = db();
  const fam = roots(date);
  const ids = fam.map((f) => f.id);
  const inIds = ids.length ? `(${ids.join(",")})` : "(NULL)";
  const out: Metric[] = [];

  // Minutos de armado: cierre de la última bolsa − inicio de la primera, por familia con todas las bolsas cerradas.
  const pack = conn
    .prepare(`SELECT order_id, MIN(started_at) AS a, MAX(closed_at) AS b, SUM(closed_at IS NULL) AS open FROM bags WHERE order_id IN ${inIds} GROUP BY order_id`)
    .all() as { order_id: number; a: string | null; b: string | null; open: number }[];
  const timed = pack.filter((p) => p.a && p.b && !p.open);
  const packMin = timed.reduce((s, p) => s + (ms(p.b!) - ms(p.a!)) / 60_000, 0);
  out.push({ key: "armado_min", label: "Minutos de armado por pedido", unit: "min", num: r1(packMin), den: timed.length, value: r1(ratio(packMin, timed.length)), target: "< 6" });

  // Errores de armado: reclamos «faltó» o «vino otra cosa» / pedidos entregados.
  const delivered = fam.filter((f) => f.status === "entregado");
  const errs = (conn.prepare(`SELECT COUNT(*) AS n FROM claims WHERE order_id IN ${inIds} AND kind IN ('faltante','equivocado') AND status != 'rechazado'`).get() as { n: number }).n;
  out.push({ key: "errores", label: "Errores de armado", unit: "%", num: errs, den: delivered.length, value: r1(pct(errs, delivered.length)), target: "< 2 %" });

  // Faltantes: asignaciones marcadas «falta» / asignaciones.
  const bi = conn.prepare(`SELECT COUNT(*) AS n, SUM(bi.state = 'falta') AS f FROM bag_items bi JOIN bags b ON b.id = bi.bag_id WHERE b.order_id IN ${inIds}`).get() as { n: number; f: number | null };
  out.push({ key: "faltantes", label: "Faltantes", unit: "%", num: bi.f ?? 0, den: bi.n, value: r1(pct(bi.f ?? 0, bi.n)), target: "< 3 %" });

  // Bolsas reales vs estimadas (error relativo medio).
  const sug = conn
    .prepare(`SELECT s.entity_id, s.suggested_json, (SELECT COUNT(*) FROM bags b WHERE b.order_id = CAST(s.entity_id AS INTEGER)) AS real FROM suggestions s WHERE s.kind = 'bolsas' AND CAST(s.entity_id AS INTEGER) IN ${inIds}`)
    .all() as { suggested_json: string; real: number }[];
  const errBags = sug.reduce((s, x) => {
    const e = JSON.parse(x.suggested_json) as { ambiente: number; frio: number };
    const est = e.ambiente + e.frio;
    return s + (est > 0 ? Math.abs(x.real - est) / est : 0);
  }, 0);
  const realBags = sug.reduce((s, x) => s + x.real, 0);
  out.push({ key: "bolsas", label: "Bolsas por pedido (reales)", unit: "bolsas", num: realBags, den: sug.length, value: r1(ratio(realBags, sug.length)) });
  out.push({ key: "bolsas_error", label: "Error de bolsas estimadas", unit: "%", num: r1(errBags * 100), den: sug.length, value: r1(sug.length ? (errBags / sug.length) * 100 : null), target: "< 10 %" });

  // Kg por pedido y $ por kg: peso real si se pesó; unidades por su peso estimado (est_kg) y se aclara.
  const kgRows = conn
    .prepare(
      `SELECT i.order_id, i.unit, i.qty, i.real_kg, i.amount, p.est_kg FROM order_items i JOIN orders o ON o.id = i.order_id
       JOIN products p ON p.id = i.product_id WHERE COALESCE(o.parent_id, o.id) IN ${inIds} AND o.status != 'cancelado'`,
    )
    .all() as { unit: string; qty: number; real_kg: number | null; amount: number; est_kg: number }[];
  const kg = kgRows.reduce((s, r) => s + (r.unit === "kg" ? r.real_kg ?? r.qty : r.qty * r.est_kg), 0);
  const sales = kgRows.reduce((s, r) => s + r.amount, 0);
  out.push({ key: "kg_pedido", label: "Kg por pedido", unit: "kg", num: r1(kg), den: fam.length, value: r1(ratio(kg, fam.length)), note: "unidades por peso estimado" });
  out.push({ key: "pesos_kg", label: "$ por kg", unit: "$/kg", num: sales, den: r1(kg), value: kg > 0 ? Math.round(sales / kg) : null });

  // Ajuste de peso promedio (% del subtotal).
  const sub = fam.reduce((s, f) => s + f.subtotal, 0);
  const adj = fam.reduce((s, f) => s + f.adjustment, 0);
  out.push({ key: "ajuste", label: "Ajuste de peso promedio", unit: "%", num: adj, den: sub, value: r1(pct(adj, sub)), target: "entre −2 y +2 %" });

  // Entregas a tiempo: entregado antes del fin de la ventana (hora Argentina) / entregados.
  const withTime = delivered.filter((d) => d.delivered_at && Number.isFinite(windowEnd(d.delivery_window)));
  const onTime = withTime.filter((d) => hourAR(d.delivered_at!) <= windowEnd(d.delivery_window)).length;
  out.push({ key: "a_tiempo", label: "Entregas a tiempo", unit: "%", num: onTime, den: withTime.length, value: r1(pct(onTime, withTime.length)), target: "> 95 %" });

  // Entregas fallidas: familias con un intento fallido / familias que salieron.
  const failed = (conn.prepare(`SELECT COUNT(DISTINCT order_id) AS n FROM delivery_attempts WHERE outcome = 'fallido' AND order_id IN ${inIds}`).get() as { n: number }).n;
  const out_ = delivered.length + failed;
  out.push({ key: "fallidas", label: "Entregas fallidas", unit: "%", num: failed, den: out_, value: r1(pct(failed, out_)), target: "< 3 %" });

  // Minutos entre entregas consecutivas (incluye la entrega en sí: no es solo viaje).
  const times = delivered.filter((d) => d.delivered_at).map((d) => ms(d.delivered_at!)).sort((a, b) => a - b);
  const gaps = times.slice(1).map((t, i) => (t - times[i]) / 60_000);
  const gapSum = gaps.reduce((s, g) => s + g, 0);
  out.push({ key: "min_parada", label: "Minutos por parada", unit: "min", num: r1(gapSum), den: gaps.length, value: r1(ratio(gapSum, gaps.length)), note: "entre entregas consecutivas, no es solo viaje" });

  // Packaging: bolsas × costo unitario, solo si el costo está configurado (no se inventa).
  const unitCost = Number(process.env.PACKAGING_COST_PER_BAG ?? NaN);
  out.push({
    key: "packaging", label: "Costo de packaging por pedido", unit: "$", num: Number.isFinite(unitCost) ? realBags * unitCost : null, den: sug.length,
    value: Number.isFinite(unitCost) && sug.length ? Math.round((realBags * unitCost) / sug.length) : null, note: Number.isFinite(unitCost) ? undefined : "falta PACKAGING_COST_PER_BAG",
  });

  // Merma: descarte cargado en Compra y su costo (costo del bulto prorrateado). Sin recepción cargada, sin datos.
  const buys = conn.prepare("SELECT received_qty, cost_total, discard_qty FROM purchases WHERE delivery_date = ? AND received_qty IS NOT NULL").all(date) as { received_qty: number; cost_total: number; discard_qty: number }[];
  const mermaCost = buys.reduce((s, b) => s + (b.received_qty > 0 ? (b.cost_total * b.discard_qty) / b.received_qty : 0), 0);
  out.push({ key: "merma", label: "Merma del día (costo del descarte)", unit: "$", num: Math.round(mermaCost), den: buys.length, value: buys.length ? Math.round(mermaCost) : null, note: buys.length ? undefined : "sin compra recibida" });
  return out;
}
const pct = (num: number, den: number) => (den > 0 ? (num / den) * 100 : null);

/** DEV-09: reclamos por pedido, $ reintegrado por venta, por producto y por armador. 2+ en la semana = alerta. */
export function claimMetrics(from: string, to: string) {
  const conn = db();
  const orders = (conn.prepare("SELECT COUNT(*) AS n FROM orders WHERE parent_id IS NULL AND status = 'entregado' AND delivery_date BETWEEN ? AND ?").get(from, to) as { n: number }).n;
  const sales = (conn.prepare("SELECT COALESCE(SUM(subtotal),0) AS s FROM orders WHERE status = 'entregado' AND delivery_date BETWEEN ? AND ?").get(from, to) as { s: number }).s;
  const base = `FROM claims k JOIN orders o ON o.id = k.order_id WHERE k.kind != 'arrepentimiento' AND k.status != 'rechazado' AND o.delivery_date BETWEEN ? AND ?`;
  const claims = (conn.prepare(`SELECT COUNT(*) AS n ${base}`).get(from, to) as { n: number }).n;
  const refunded = (conn.prepare(`SELECT COALESCE(SUM(k.amount),0) AS s ${base} AND k.status IN ('aprobado','resuelto') AND COALESCE(k.resolution,'') != 'reposicion'`).get(from, to) as { s: number }).s;
  const byProduct = conn
    .prepare(`SELECT i.product_id, i.name, COUNT(*) AS n FROM claims k JOIN orders o ON o.id = k.order_id JOIN order_items i ON i.id = k.item_id WHERE k.kind != 'arrepentimiento' AND k.status != 'rechazado' AND o.delivery_date BETWEEN ? AND ? GROUP BY i.product_id ORDER BY n DESC`)
    .all(from, to) as { product_id: number; name: string; n: number }[];
  // Armador: quien empezó la bolsa donde iba el ítem reclamado.
  const byPacker = conn
    .prepare(
      `SELECT b.started_by AS packer, COUNT(DISTINCT k.id) AS n FROM claims k JOIN orders o ON o.id = k.order_id JOIN bag_items bi ON bi.item_id = k.item_id
       JOIN bags b ON b.id = bi.bag_id WHERE k.kind != 'arrepentimiento' AND k.status != 'rechazado' AND o.delivery_date BETWEEN ? AND ? AND b.started_by IS NOT NULL GROUP BY b.started_by ORDER BY n DESC`,
    )
    .all(from, to) as { packer: string; n: number }[];
  return {
    claimsPerOrder: { num: claims, den: orders, value: r1(pct(claims, orders)) },
    refundedPerSale: { num: refunded, den: sales, value: r1(pct(refunded, sales)) },
    byProduct,
    byPacker,
  };
}

/** Productos con 2 o más reclamos en los últimos 7 días (para marcar en Compra). */
export function flaggedProducts(today: string): Set<number> {
  const from = new Date(new Date(`${today}T12:00:00Z`).getTime() - 6 * 86_400_000).toISOString().slice(0, 10);
  return new Set(claimMetrics(from, today).byProduct.filter((p) => p.n >= 2).map((p) => p.product_id));
}

/** SUG-03 (el reemplazo es una decisión del armador, no una sugerencia con valor: no entra): por tipo de sugerencia, % aceptado sin cambios y corrección media. >30 % corregido = revisar supuestos. */
export function suggestionMetrics() {
  const rows = db().prepare("SELECT kind, suggested_json, accepted_json FROM suggestions WHERE accepted_json IS NOT NULL AND kind != 'reemplazo'").all() as { kind: string; suggested_json: string; accepted_json: string }[];
  const by = new Map<string, { n: number; same: number; corr: number }>();
  for (const r of rows) {
    const s = JSON.parse(r.suggested_json) as Record<string, unknown>;
    const a = JSON.parse(r.accepted_json) as Record<string, unknown>;
    const nums = (o: Record<string, unknown>) => Object.entries(o).filter(([k, v]) => typeof v === "number" && k !== "pedido") as [string, number][];
    const sv = nums(s);
    const diff = sv.reduce((t, [k, v]) => t + Math.abs(((a[k] as number | undefined) ?? v) - v), 0);
    const total = sv.reduce((t, [, v]) => t + v, 0);
    const same = diff === 0; // aceptar igual también cuenta (SUG-02)
    const e = by.get(r.kind) ?? { n: 0, same: 0, corr: 0 };
    e.n += 1;
    if (same) e.same += 1;
    e.corr += total > 0 ? diff / total : 0;
    by.set(r.kind, e);
  }
  return [...by.entries()].map(([kind, e]) => {
    const unchanged = (e.same / e.n) * 100;
    return { kind, n: e.n, unchangedPct: r1(unchanged), meanCorrectionPct: r1((e.corr / e.n) * 100), review: 100 - unchanged > 30 };
  });
}

/** Guardar el cierre: snapshot nuevo con versión; los anteriores quedan. Solo admin. */
export function saveClosing(date: string, actor: Actor, notes = ""): { ok: true; version: number } | { ok: false; error: string } {
  if (!(actor.kind === "staff" && actor.role === "admin")) return { ok: false, error: "Solo el admin guarda el cierre." };
  const conn = db();
  return conn.transaction(() => {
    const v = ((conn.prepare("SELECT MAX(version) AS v FROM day_closings WHERE delivery_date = ?").get(date) as { v: number | null }).v ?? 0) + 1;
    conn
      .prepare("INSERT INTO day_closings (delivery_date, version, metrics_json, notes, created_by) VALUES (?,?,?,?,?)")
      .run(date, v, JSON.stringify({ dia: dayMetrics(date), sugerencias: suggestionMetrics() }), notes.trim().slice(0, 1000), actor.id);
    return { ok: true as const, version: v };
  })();
}

export function closings(date: string) {
  return db().prepare("SELECT version, created_by, created_at, notes FROM day_closings WHERE delivery_date = ? ORDER BY version DESC").all(date) as { version: number; created_by: string; created_at: string; notes: string }[];
}
