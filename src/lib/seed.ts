// Catálogo inicial. Precios de referencia del piloto, redondeados a $10.
// Bultos según el boletín del Mercado Central del 20/11/2026 (calidad 1A).
// Proveedores "a definir" hasta cotizar en el Mercado.
import catalog from "./catalog.json";
import type { Product } from "./types";

type Seed = Omit<Product, "id" | "active">;
type Curated = Omit<Seed, "sort" | "presentation"> & { presentation?: string };

const V = "Puesto verduras (a definir)";
const F = "Puesto frutas (a definir)";

const CURATED: Curated[] = [
  { slug: "papa", name: "Papa", category: "Verduras", unit: "kg", step: 0.5, est_kg: 1, bulto_qty: 18, bulto_label: "bolsa 18 kg", storage: "ambiente", supplier: V, price: 1680 },
  { slug: "cebolla", name: "Cebolla", category: "Verduras", unit: "kg", step: 0.5, est_kg: 1, bulto_qty: 20, bulto_label: "bolsa 20 kg", storage: "ambiente", supplier: V, price: 1340 },
  { slug: "zanahoria", name: "Zanahoria", category: "Verduras", unit: "kg", step: 0.5, est_kg: 1, bulto_qty: 10, bulto_label: "bolsa 10 kg", storage: "ambiente", supplier: V, price: 1630 },
  { slug: "batata", name: "Batata", category: "Verduras", unit: "kg", step: 0.5, est_kg: 1, bulto_qty: 13, bulto_label: "cajón 13 kg", storage: "ambiente", supplier: V, price: 3470 },
  { slug: "zapallito", name: "Zapallito", category: "Verduras", unit: "kg", step: 0.5, est_kg: 1, bulto_qty: 12, bulto_label: "cajón 12 kg", storage: "ambiente", supplier: V, price: 1240 },
  { slug: "tomate-redondo", name: "Tomate redondo", category: "Verduras", unit: "kg", step: 0.5, est_kg: 1, bulto_qty: 18, bulto_label: "cajón 18 kg", storage: "fragil", supplier: V, price: 3710 },
  { slug: "tomate-perita", name: "Tomate perita", category: "Verduras", unit: "kg", step: 0.5, est_kg: 1, bulto_qty: 18, bulto_label: "cajón 18 kg", storage: "fragil", supplier: V, price: 2480 },
  { slug: "lechuga", name: "Lechuga capuchina", category: "Hojas y verdes", unit: "unidad", step: 1, est_kg: 0.4, bulto_qty: 20, bulto_label: "jaula 8 kg (~20 u.)", storage: "frio", supplier: V, price: 1390 },
  { slug: "brocoli", name: "Brócoli", category: "Verduras", unit: "unidad", step: 1, est_kg: 0.5, bulto_qty: 16, bulto_label: "caja 8 kg (~16 u.)", storage: "frio", supplier: V, price: 1580 },
  { slug: "morron-rojo", name: "Morrón rojo", category: "Verduras", unit: "unidad", step: 1, est_kg: 0.2, bulto_qty: 40, bulto_label: "caja 8 kg (~40 u.)", storage: "ambiente", supplier: V, price: 950 },
  { slug: "morron-verde", name: "Morrón verde", category: "Verduras", unit: "unidad", step: 1, est_kg: 0.2, bulto_qty: 40, bulto_label: "caja 8 kg (~40 u.)", storage: "ambiente", supplier: V, price: 690 },
  { slug: "banana", name: "Banana", category: "Frutas", unit: "kg", step: 0.5, est_kg: 1, bulto_qty: 20, bulto_label: "caja 20 kg", storage: "fragil", supplier: F, price: 3170 },
  { slug: "manzana-roja", name: "Manzana roja", category: "Frutas", unit: "kg", step: 0.5, est_kg: 1, bulto_qty: 18, bulto_label: "caja 18 kg", storage: "ambiente", supplier: F, price: 5170 },
  { slug: "naranja", name: "Naranja", category: "Frutas", unit: "kg", step: 0.5, est_kg: 1, bulto_qty: 18, bulto_label: "caja 18 kg", storage: "ambiente", supplier: F, price: 940 },
  { slug: "limon", name: "Limón", category: "Frutas", unit: "kg", step: 0.5, est_kg: 1, bulto_qty: 18, bulto_label: "caja 18 kg", storage: "ambiente", supplier: F, price: 1880 },
  { slug: "palta-hass", name: "Palta Hass", category: "Frutas", unit: "unidad", step: 1, est_kg: 0.22, bulto_qty: 45, bulto_label: "caja 10 kg (~45 u.)", storage: "fragil", supplier: F, price: 1850 },
  { slug: "huevos", name: "Huevos (maple de 30)", category: "Huevos", unit: "maple", step: 1, est_kg: 1.9, bulto_qty: 12, bulto_label: "cajón 12 maples", storage: "fragil", supplier: "Huevos (a definir)", price: 5910 },
];

type CatalogRow = Partial<Seed> & { slug: string; category: string; sort: number; curado?: boolean };

/**
 * Catálogo completo: lo genera research/build_catalogo_web.py a partir de los precios de referencia del piloto.
 * Los curados (bultos verificados en el boletín) mantienen sus datos; el catálogo pone orden y categoría.
 */
export const SEED_PRODUCTS: Seed[] = (catalog as CatalogRow[]).map((row) => {
  const cur = CURATED.find((c) => c.slug === row.slug);
  if (cur) {
    const presentation =
      cur.presentation ?? (cur.unit === "unidad" ? `unidad ≈ ${Math.round(cur.est_kg * 1000)} g` : "");
    return { ...cur, presentation, category: row.category, sort: row.sort };
  }
  const { curado: _c, ...rest } = row as CatalogRow & { arta?: unknown };
  delete (rest as { arta?: unknown }).arta;
  return rest as Seed;
});

/** Canasta tipo para 2 personas por semana. */
export const CANASTA: { slug: string; qty: number }[] = [
  { slug: "papa", qty: 1.5 },
  { slug: "cebolla", qty: 1 },
  { slug: "zanahoria", qty: 1 },
  { slug: "batata", qty: 1 },
  { slug: "zapallito", qty: 0.5 },
  { slug: "tomate-redondo", qty: 1.5 },
  { slug: "lechuga", qty: 1 },
  { slug: "brocoli", qty: 1 },
  { slug: "morron-rojo", qty: 1 },
  { slug: "banana", qty: 1.5 },
  { slug: "manzana-roja", qty: 1.5 },
  { slug: "naranja", qty: 1.5 },
  { slug: "limon", qty: 0.5 },
  { slug: "palta-hass", qty: 2 },
];
