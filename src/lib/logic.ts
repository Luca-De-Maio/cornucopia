// Cuentas puras, sin base de datos: se usan en el servidor, en el navegador y en los tests.
import { CONTAINERS, CUTOFF_HOUR, DELIVERY_WEEKDAYS, LITERS_PER_MAPLE, MIN_ORDER, SHIPPING_UNDER_MIN, WEIGHT_TOLERANCE, type BagKind } from "./config";
import type { Product, Unit } from "./types";

export interface Line {
  product: Pick<Product, "id" | "price" | "unit" | "step">;
  qty: number;
}

export function lineAmount(price: number, qty: number): number {
  return Math.round(price * qty);
}

export interface Quote {
  subtotal: number;
  shipping: number;
  /** Positivo: saldo a favor que se descuenta. Negativo: deuda que se suma. */
  creditApplied: number;
  total: number;
  missingForFreeShipping: number;
}

export function quote(lines: Line[], credit = 0): Quote {
  const subtotal = lines.reduce((s, l) => s + lineAmount(l.product.price, l.qty), 0);
  const shipping = subtotal > 0 && subtotal < MIN_ORDER ? SHIPPING_UNDER_MIN : 0;
  const gross = subtotal + shipping;
  const creditApplied = credit > 0 ? Math.min(credit, gross) : credit < 0 ? credit : 0;
  return {
    subtotal,
    shipping,
    creditApplied,
    total: gross - creditApplied,
    missingForFreeShipping: Math.max(0, MIN_ORDER - subtotal),
  };
}

/** La cantidad tiene que ser positiva y múltiplo del paso del producto. */
export function validQty(qty: number, step: number): boolean {
  if (!Number.isFinite(qty) || qty <= 0 || qty > 50) return false;
  const n = qty / step;
  return Math.abs(n - Math.round(n)) < 1e-9;
}

/**
 * Ajuste por peso de un ítem vendido por kilo.
 * Positivo = el cliente debe (pesó más), negativo = saldo a favor (pesó menos).
 * Lo que pesa de más se cobra hasta la tolerancia; el resto lo absorbemos.
 */
export function weightAdjustment(unit: Unit, price: number, qty: number, realKg: number | null): number {
  if (unit !== "kg" || realKg === null || !Number.isFinite(realKg)) return 0;
  const diff = Math.round((realKg - qty) * price);
  const cap = Math.round(qty * price * WEIGHT_TOLERANCE);
  return diff > 0 ? Math.min(diff, cap) : diff;
}

export interface ConsolidatedRow {
  productId: number;
  name: string;
  unit: Unit;
  supplier: string;
  bultoLabel: string;
  bultoQty: number;
  ordered: number;
  bultos: number;
  leftover: number;
  orders: number;
}

/** Suma lo pedido por producto y lo redondea a bultos del Mercado Central. */
export function consolidate(
  rows: { product: Pick<Product, "id" | "name" | "unit" | "supplier" | "bulto_label" | "bulto_qty">; qty: number }[],
): ConsolidatedRow[] {
  const map = new Map<number, ConsolidatedRow>();
  for (const { product: p, qty } of rows) {
    const r = map.get(p.id) ?? {
      productId: p.id,
      name: p.name,
      unit: p.unit,
      supplier: p.supplier,
      bultoLabel: p.bulto_label,
      bultoQty: p.bulto_qty,
      ordered: 0,
      bultos: 0,
      leftover: 0,
      orders: 0,
    };
    r.ordered = round2(r.ordered + qty);
    r.orders += 1;
    map.set(p.id, r);
  }
  for (const r of map.values()) {
    r.bultos = Math.ceil(r.ordered / r.bultoQty - 1e-9);
    r.leftover = round2(r.bultos * r.bultoQty - r.ordered);
  }
  return [...map.values()].sort((a, b) => a.supplier.localeCompare(b.supplier) || a.name.localeCompare(b.name));
}

/**
 * Próximas fechas de reparto que todavía aceptan pedidos.
 * Argentina no tiene horario de verano: se trabaja en UTC-3 fijo.
 */
/** Momento del cierre de pedidos para una fecha de entrega: el día anterior a las CUTOFF_HOUR (hora AR, UTC−3). */
export function cutoffAt(date: string, cutoffHour = CUTOFF_HOUR): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1, cutoffHour + 3));
}

export function deliveryDates(now: Date, count = 3, weekdays = DELIVERY_WEEKDAYS, cutoffHour = CUTOFF_HOUR): string[] {
  const ar = new Date(now.getTime() - 3 * 3_600_000);
  const out: string[] = [];
  for (let i = 1; out.length < count && i < 120; i++) {
    const d = new Date(Date.UTC(ar.getUTCFullYear(), ar.getUTCMonth(), ar.getUTCDate() + i));
    if (!weekdays.includes(d.getUTCDay())) continue;
    const cutoff = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - 1, cutoffHour);
    if (ar.getTime() >= cutoff) continue;
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ── Bolsas (FO §3.1, portado de research/operaciones/calc_cajas.py) ─────────────────────────────────────────────

/** Clase de forma por slug → litros a granel por kilo y fragilidad [supuesto hasta medir]. */
const SHAPES: [string, number, 1 | 2 | 3, string[]][] = [
  ["raiz", 1.5, 1, ["papa", "papines", "batata", "boniato", "remolacha", "zanahoria", "cebolla", "ajo", "jengibre"]],
  ["entera", 1.6, 1, ["calabaza", "cabutia", "anana", "melon", "repollo", "coliflor", "sandia"]],
  ["redonda", 1.8, 2, ["manzana", "naranja", "limon", "lima", "pera", "mandarina", "pomelo", "tomate", "kiwi", "ciruela", "palta", "durazno", "granada", "mango", "maracuya", "papaya", "rabanito"]],
  ["alargada", 2.3, 2, ["zapallito", "zucchini", "berenjena", "pepino", "morron", "chaucha", "banana", "platano", "choclo", "esparrago", "jalapeno", "alcaucil"]],
  ["hoja", 6.0, 3, ["lechuga", "acelga", "espinaca", "kale", "rucula", "perejil", "albahaca", "apio", "puerro", "verdeo", "radicheta", "akusay", "pak-choi", "hinojo", "endivia", "aromaticas", "brocoli", "repollitos"]],
  ["bandeja", 2.5, 3, ["frutilla", "arandano", "uva", "cherry", "champinon", "girgola", "portobello", "brote", "flores", "codorniz"]],
];

export function shapeOf(slug: string): { liters_per_kg: number; crush: 1 | 2 | 3 } {
  for (const [, lpk, crush, keys] of SHAPES) if (keys.some((k) => slug.includes(k))) return { liters_per_kg: lpk, crush };
  return { liters_per_kg: 2.0, crush: 2 };
}

export interface BagLine {
  itemId: number;
  qty: number; // en la unidad del producto
  unit: Unit;
  step: number;
  kgPerUnit: number; // 1 si es por kg; est_kg si es por unidad o maple
  litersPerKg: number;
  crush: 1 | 2 | 3;
  cold: boolean;
  egg: boolean;
  pick: number;
}
export interface PlannedBag {
  kind: BagKind;
  items: { itemId: number; qty: number }[];
  kg: number;
}

const ceil = (x: number) => Math.ceil(x - 1e-9);

/** Cuántas bolsas por grupo: max(por volumen, por peso, 1). Grupo vacío: 0. */
export function bagCount(lines: Pick<BagLine, "qty" | "unit" | "kgPerUnit" | "litersPerKg">[], kind: BagKind): number {
  if (!lines.length) return 0;
  const c = CONTAINERS[kind];
  const kg = lines.reduce((s, l) => s + l.qty * l.kgPerUnit, 0);
  const lt = lines.reduce((s, l) => s + (l.unit === "maple" ? l.qty * LITERS_PER_MAPLE : l.qty * l.kgPerUnit * l.litersPerKg), 0);
  return Math.max(ceil(lt / (c.liters * c.fill)), ceil(kg / c.maxKg), 1);
}

/**
 * Reparto: duro y pesado primero (crush asc, kg desc), first-fit por kg. Un ítem por kilo se puede partir en pasos
 * del producto si no entra entero; por unidad o maple no se parte. Lo frágil y los huevos van a la última bolsa.
 * La suma de lo asignado de cada ítem es igual a lo pedido.
 */
export function planBags(lines: BagLine[]): PlannedBag[] {
  const out: PlannedBag[] = [];
  for (const kind of ["ambiente", "frio"] as BagKind[]) {
    const group = lines.filter((l) => (kind === "frio") === l.cold);
    const n = bagCount(group, kind);
    if (!n) continue;
    const max = CONTAINERS[kind].maxKg;
    const bags: PlannedBag[] = Array.from({ length: n }, () => ({ kind, items: [], kg: 0 }));
    const add = (b: PlannedBag, l: BagLine, qty: number) => {
      const prev = b.items.find((i) => i.itemId === l.itemId);
      if (prev) prev.qty = round3(prev.qty + qty);
      else b.items.push({ itemId: l.itemId, qty: round3(qty) });
      b.kg += qty * l.kgPerUnit;
    };
    const sorted = [...group].sort((a, b) => a.crush - b.crush || b.qty * b.kgPerUnit - a.qty * a.kgPerUnit || a.pick - b.pick);
    for (const l of sorted) {
      const last = bags[bags.length - 1];
      if (l.egg || l.crush === 3) {
        add(last, l, l.qty);
        continue;
      }
      const kg = l.qty * l.kgPerUnit;
      const fit = bags.find((b) => b.kg + kg <= max + 1e-9);
      if (fit) {
        add(fit, l, l.qty);
        continue;
      }
      if (l.unit !== "kg") {
        // Indivisible: a la bolsa más liviana.
        add(bags.reduce((a, b) => (b.kg < a.kg ? b : a)), l, l.qty);
        continue;
      }
      let left = l.qty;
      for (const b of bags) {
        if (left <= 1e-9) break;
        const room = Math.floor((max - b.kg) / l.step + 1e-9) * l.step;
        const take = Math.min(left, room);
        if (take > 1e-9) {
          add(b, l, take);
          left = round3(left - take);
        }
      }
      if (left > 1e-9) add(bags.reduce((a, b) => (b.kg < a.kg ? b : a)), l, left);
    }
    out.push(...bags);
  }
  return out;
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;

/** Fecha de hoy en Argentina (UTC-3 fijo), AAAA-MM-DD. */
export function todayAR(now = new Date()): string {
  return new Date(now.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
}
