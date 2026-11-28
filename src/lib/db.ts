// Base local en SQLite (data/verdu.db). Toda la persistencia pasa por acá y por data.ts,
// así el paso a Postgres para subirla a internet toca solo estos dos archivos.
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { SEED_PRODUCTS } from "./seed";
import { shapeOf } from "./logic";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  unit TEXT NOT NULL CHECK (unit IN ('kg','unidad','maple')),
  step REAL NOT NULL,
  est_kg REAL NOT NULL,
  bulto_qty REAL NOT NULL,
  bulto_label TEXT NOT NULL,
  presentation TEXT NOT NULL DEFAULT '',
  storage TEXT NOT NULL CHECK (storage IN ('frio','ambiente','fragil')),
  supplier TEXT NOT NULL,
  price INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY,
  phone TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  zone TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY,
  number TEXT UNIQUE,
  token TEXT NOT NULL,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  address TEXT NOT NULL,
  zone TEXT NOT NULL,
  delivery_date TEXT NOT NULL,
  delivery_window TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pendiente_pago',
  payment_method TEXT NOT NULL,
  subtotal INTEGER NOT NULL,
  shipping INTEGER NOT NULL,
  credit_applied INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL,
  adjustment INTEGER NOT NULL DEFAULT 0,
  route_order INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  packed_at TEXT,
  delivered_at TEXT
);
CREATE INDEX IF NOT EXISTS orders_date ON orders(delivery_date);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  storage TEXT NOT NULL,
  price INTEGER NOT NULL,
  qty REAL NOT NULL,
  amount INTEGER NOT NULL,
  real_kg REAL,
  adjustment INTEGER NOT NULL DEFAULT 0
);
-- Saldo del cliente: positivo a favor, negativo debe.
CREATE TABLE IF NOT EXISTS credits (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  order_id INTEGER REFERENCES orders(id),
  amount INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

const g = globalThis as unknown as { __verduDb?: Database.Database };

function migrate(conn: Database.Database) {
  const cols = (conn.prepare("PRAGMA table_info(products)").all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes("presentation")) conn.exec("ALTER TABLE products ADD COLUMN presentation TEXT NOT NULL DEFAULT ''");
  // P00: el teléfono escrito en el checkout no prueba que el cliente sea el dueño del número.
  // El saldo solo se usa si alguien del negocio verificó el número por WhatsApp (verified_at).
  const cust = (conn.prepare("PRAGMA table_info(customers)").all() as { name: string }[]).map((c) => c.name);
  if (!cust.includes("verified_at")) conn.exec("ALTER TABLE customers ADD COLUMN verified_at TEXT");
  // P00: el nombre de contacto va en el pedido; un pedido nuevo no pisa el perfil del cliente.
  const ord = (conn.prepare("PRAGMA table_info(orders)").all() as { name: string }[]).map((c) => c.name);
  if (!ord.includes("contact_name")) conn.exec("ALTER TABLE orders ADD COLUMN contact_name TEXT");
  migrateP02(conn);
  migrateP03(conn);
  migrateP05(conn);
  migrateP06(conn);
  migrateP07(conn);
  migrateP08(conn);
  migrateP09(conn);
  migrateP10(conn);
  migrateP12(conn);
  migrateP13(conn);
  migrateP14(conn);
  migrateP16(conn);
  migrateP17(conn);
  migrateP19(conn);
}

/** Cierre del día con versiones: cada «Guardar cierre» agrega un snapshot; no se pisa el anterior (FO §7.2). */
function migrateP19(conn: Database.Database) {
  conn.exec(`
CREATE TABLE IF NOT EXISTS day_closings (
  id INTEGER PRIMARY KEY,
  delivery_date TEXT NOT NULL,
  version INTEGER NOT NULL,
  metrics_json TEXT NOT NULL,
  notes TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (delivery_date, version)
);
CREATE TRIGGER IF NOT EXISTS closings_no_change BEFORE UPDATE ON day_closings BEGIN SELECT RAISE(ABORT, 'cierre: no se edita, se guarda otra versión'); END;
CREATE TRIGGER IF NOT EXISTS closings_no_delete BEFORE DELETE ON day_closings BEGIN SELECT RAISE(ABORT, 'cierre: no se borra'); END;`);
}

/** P17: reclamos con resolución (DEV-01..07), reposición vinculada y devoluciones manuales con clave única. */
function migrateP17(conn: Database.Database) {
  const add = (t: string, n: string, d: string) => {
    const cols = new Set((conn.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name));
    if (!cols.has(n)) conn.exec(`ALTER TABLE ${t} ADD COLUMN ${n} ${d}`);
  };
  add("claims", "customer_id", "INTEGER REFERENCES customers(id)");
  add("claims", "resolution_note", "TEXT");
  add("claims", "replacement_order_id", "INTEGER REFERENCES orders(id)");
  add("claims", "auto", "INTEGER NOT NULL DEFAULT 0");
  add("orders", "replacement_claim_id", "INTEGER");
  conn.exec(`
CREATE TABLE IF NOT EXISTS refunds (
  id INTEGER PRIMARY KEY,
  claim_id INTEGER REFERENCES claims(id),
  order_id INTEGER NOT NULL REFERENCES orders(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL CHECK (method IN ('transferencia','mercadopago')),
  provider_refund_id TEXT UNIQUE,
  manual_key TEXT UNIQUE,
  receipt_ref TEXT,
  actor_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (provider_refund_id IS NOT NULL OR manual_key IS NOT NULL)
);
CREATE TRIGGER IF NOT EXISTS refunds_no_change BEFORE UPDATE ON refunds BEGIN SELECT RAISE(ABORT, 'devolución: no se edita'); END;
CREATE TRIGGER IF NOT EXISTS refunds_no_delete BEFORE DELETE ON refunds BEGIN SELECT RAISE(ABORT, 'devolución: no se borra'); END;`);
}

/** P16: scans de carga y entrega por bolsa e intentos de entrega. Sin columnas de GPS (DIF-02). */
function migrateP16(conn: Database.Database) {
  conn.exec(`
CREATE TABLE IF NOT EXISTS bag_scans (
  id INTEGER PRIMARY KEY,
  bag_id INTEGER NOT NULL REFERENCES bags(id),
  kind TEXT NOT NULL CHECK (kind IN ('carga','entrega')),
  actor_id TEXT NOT NULL,
  manual INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (bag_id, kind)
);
CREATE TABLE IF NOT EXISTS delivery_attempts (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  outcome TEXT NOT NULL CHECK (outcome IN ('entregado','fallido')),
  reason TEXT,
  photo_key TEXT,
  actor_id TEXT NOT NULL,
  previous_id INTEGER REFERENCES delivery_attempts(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS scans_no_change BEFORE UPDATE ON bag_scans BEGIN SELECT RAISE(ABORT, 'scan: no se edita'); END;
CREATE TRIGGER IF NOT EXISTS scans_no_delete BEFORE DELETE ON bag_scans BEGIN SELECT RAISE(ABORT, 'scan: no se borra'); END;
CREATE TRIGGER IF NOT EXISTS attempts_no_change BEFORE UPDATE ON delivery_attempts BEGIN SELECT RAISE(ABORT, 'intento: no se edita'); END;
CREATE TRIGGER IF NOT EXISTS attempts_no_delete BEFORE DELETE ON delivery_attempts BEGIN SELECT RAISE(ABORT, 'intento: no se borra'); END;`);
}

/**
 * P14: dirección verificada (RUT-01/02). Lo que viene de antes queda «sin_verificar»: no se inventan coordenadas.
 * La caché guarda solo la consulta normalizada (calle, altura, localidad), nunca piso, depto ni datos del cliente.
 */
function migrateP14(conn: Database.Database) {
  const cols = new Set((conn.prepare("PRAGMA table_info(orders)").all() as { name: string }[]).map((c) => c.name));
  for (const [n, d] of [
    ["geo_status", "TEXT NOT NULL DEFAULT 'sin_verificar' CHECK (geo_status IN ('sin_verificar','resuelta','confirmada','ambigua','fuera','sin_servicio'))"],
    ["geo_lat", "REAL"], ["geo_lng", "REAL"], ["geo_query", "TEXT"], ["geo_source", "TEXT"], ["geo_at", "TEXT"], ["geo_zone", "TEXT"],
    ["geo_zones_version", "TEXT"], ["pin_confirmed_at", "TEXT"], ["pin_confirmed_by", "TEXT"],
  ] as const) if (!cols.has(n)) conn.exec(`ALTER TABLE orders ADD COLUMN ${n} ${d}`);
  conn.exec(`
CREATE TABLE IF NOT EXISTS geocode_cache (
  query TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  lat REAL,
  lng REAL,
  source TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);`);
}

/**
 * P13: compra aceptada y recibida por día y producto (FO §4.1), y mediciones de volumen con versión (FO §7.1).
 * Las mediciones son historial: no se editan ni se borran.
 */
function migrateP13(conn: Database.Database) {
  conn.exec(`
CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY,
  delivery_date TEXT NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products(id),
  supplier TEXT NOT NULL,
  ordered_qty REAL NOT NULL,
  suggested_bultos INTEGER NOT NULL,
  accepted_bultos INTEGER NOT NULL CHECK (accepted_bultos >= 0),
  bulto_qty REAL NOT NULL,
  accepted_by TEXT NOT NULL,
  accepted_at TEXT NOT NULL,
  received_qty REAL CHECK (received_qty >= 0),
  cost_total INTEGER CHECK (cost_total >= 0),
  discard_qty REAL CHECK (discard_qty >= 0),
  received_by TEXT,
  received_at TEXT,
  UNIQUE (delivery_date, product_id)
);
CREATE TABLE IF NOT EXISTS product_measurements (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  version INTEGER NOT NULL,
  kg REAL NOT NULL CHECK (kg > 0),
  liters REAL NOT NULL CHECK (liters > 0),
  liters_per_kg REAL NOT NULL,
  measured_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (product_id, version)
);
CREATE TRIGGER IF NOT EXISTS measurements_no_update BEFORE UPDATE ON product_measurements
BEGIN SELECT RAISE(ABORT, 'medición: no se edita, se carga una nueva'); END;
CREATE TRIGGER IF NOT EXISTS measurements_no_delete BEFORE DELETE ON product_measurements
BEGIN SELECT RAISE(ABORT, 'medición: no se borra'); END;`);
  const cols = new Set((conn.prepare("PRAGMA table_info(products)").all() as { name: string }[]).map((c) => c.name));
  if (!cols.has("shape_version")) conn.exec("ALTER TABLE products ADD COLUMN shape_version INTEGER NOT NULL DEFAULT 0");
  // Qué versión de medición usó cada sugerencia: recalibrar no cambia lo ya sugerido ni cómo se explica.
  const scols = new Set((conn.prepare("PRAGMA table_info(suggestions)").all() as { name: string }[]).map((c) => c.name));
  if (!scols.has("inputs_json")) conn.exec("ALTER TABLE suggestions ADD COLUMN inputs_json TEXT");
}

/** P12: estado por asignación de bolsa, quién armó/cerró/controló y foto (FO §4.2, ARM-03/05). */
function migrateP12(conn: Database.Database) {
  const add = (table: string, name: string, def: string) => {
    const cols = new Set((conn.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name));
    if (!cols.has(name)) conn.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`);
  };
  add("bag_items", "state", "TEXT NOT NULL DEFAULT 'pendiente' CHECK (state IN ('pendiente','listo','falta','reemplazado'))");
  add("bag_items", "real_kg", "REAL");
  add("bag_items", "note", "TEXT");
  add("bag_items", "resolved_by", "TEXT");
  add("bag_items", "resolved_at", "TEXT");
  for (const [n, d] of [["started_at", "TEXT"], ["started_by", "TEXT"], ["closed_at", "TEXT"], ["closed_by", "TEXT"], ["photo_key", "TEXT"],
    ["needs_review", "INTEGER NOT NULL DEFAULT 0"], ["reviewed_by", "TEXT"], ["reviewed_at", "TEXT"]] as const) add("bags", n, d);
  // Una bolsa cerrada no se borra ni se reabre.
  conn.exec(`
CREATE TRIGGER IF NOT EXISTS bags_closed_no_delete BEFORE DELETE ON bags WHEN OLD.status = 'cerrada'
BEGIN SELECT RAISE(ABORT, 'bolsa cerrada: no se borra'); END;
CREATE TRIGGER IF NOT EXISTS bags_closed_no_reopen BEFORE UPDATE OF status ON bags WHEN OLD.status = 'cerrada'
BEGIN SELECT RAISE(ABORT, 'bolsa cerrada: no se reabre'); END;`);
}

/**
 * Forma inicial de los productos que todavía no la tienen (pick_order 0): litros por kilo y fragilidad según la clase
 * [supuesto, se ajusta después]. Orden de recolección: lo duro primero, lo frágil y los huevos al final (ARM-02).
 */
function backfillShapes(conn: Database.Database) {
  const rows = conn.prepare("SELECT id, slug, unit, storage, sort FROM products WHERE pick_order = 0").all() as { id: number; slug: string; unit: string; storage: string; sort: number }[];
  const upd = conn.prepare("UPDATE products SET liters_per_kg = ?, crush = ?, pick_order = ? WHERE id = ?");
  for (const r of rows) {
    const sh = shapeOf(r.slug);
    const crush = r.unit === "maple" || r.storage === "fragil" ? 3 : sh.crush;
    // Los huevos, últimos de todo: van arriba en la última bolsa.
    const base = r.unit === "maple" ? 4000 : crush * 1000 + (r.storage === "frio" ? 500 : 0);
    upd.run(sh.liters_per_kg, crush, base + r.sort + 1, r.id);
  }
}

/** P10: forma de cada producto, bolsas con código y sugerencias (FO §2–§3, SUG-01, ARM-02). */
function migrateP10(conn: Database.Database) {
  const cols = new Set((conn.prepare("PRAGMA table_info(products)").all() as { name: string }[]).map((c) => c.name));
  if (!cols.has("liters_per_kg")) conn.exec("ALTER TABLE products ADD COLUMN liters_per_kg REAL NOT NULL DEFAULT 2.0");
  if (!cols.has("crush")) conn.exec("ALTER TABLE products ADD COLUMN crush INTEGER NOT NULL DEFAULT 2 CHECK (crush IN (1,2,3))");
  if (!cols.has("pick_order")) conn.exec("ALTER TABLE products ADD COLUMN pick_order INTEGER NOT NULL DEFAULT 0");
  conn.exec(`
CREATE TABLE IF NOT EXISTS bags (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  code TEXT NOT NULL UNIQUE,
  letter TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('ambiente','frio')),
  status TEXT NOT NULL DEFAULT 'abierta' CHECK (status IN ('abierta','cerrada')),
  model TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (order_id, letter)
);
CREATE TABLE IF NOT EXISTS bag_items (
  bag_id INTEGER NOT NULL REFERENCES bags(id),
  item_id INTEGER NOT NULL REFERENCES order_items(id),
  qty REAL NOT NULL CHECK (qty > 0),
  PRIMARY KEY (bag_id, item_id)
);
CREATE TABLE IF NOT EXISTS suggestions (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  suggested_json TEXT NOT NULL,
  accepted_json TEXT,
  accepted_by TEXT,
  model TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  accepted_at TEXT
);
CREATE INDEX IF NOT EXISTS suggestions_entity ON suggestions(kind, entity, entity_id);`);
}

/** P09: pedidos agregados (AGR-*). Un solo nivel; el hijo hereda todo del padre. */
function migrateP09(conn: Database.Database) {
  const cols = new Set((conn.prepare("PRAGMA table_info(orders)").all() as { name: string }[]).map((c) => c.name));
  if (!cols.has("parent_id")) conn.exec("ALTER TABLE orders ADD COLUMN parent_id INTEGER REFERENCES orders(id)");
  conn.exec("CREATE INDEX IF NOT EXISTS orders_parent ON orders(parent_id) WHERE parent_id IS NOT NULL");
}

/** P08: reajuste cobrable versionado (REA-*). Una sola versión abierta por pedido; el monto no se edita. */
function migrateP08(conn: Database.Database) {
  conn.exec(`
CREATE TABLE IF NOT EXISTS adjustment_charges (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  version INTEGER NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  status TEXT NOT NULL CHECK (status IN ('abierto','pagado','anulado','absorbido')),
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  settled_at TEXT,
  settled_by TEXT,
  UNIQUE (order_id, version)
);
CREATE UNIQUE INDEX IF NOT EXISTS adjustment_charges_one_open ON adjustment_charges(order_id) WHERE status = 'abierto';
CREATE TRIGGER IF NOT EXISTS adjustment_charges_guard BEFORE UPDATE ON adjustment_charges
WHEN NEW.amount != OLD.amount OR NEW.order_id != OLD.order_id OR NEW.version != OLD.version OR OLD.status != 'abierto'
BEGIN SELECT RAISE(ABORT, 'reajuste: solo se cierra una versión abierta; el monto no se edita'); END;
CREATE TRIGGER IF NOT EXISTS adjustment_charges_no_delete BEFORE DELETE ON adjustment_charges
BEGIN SELECT RAISE(ABORT, 'reajuste: no se borra'); END;`);
}

/** P07: pagos con id único del proveedor (o del comprobante manual) y bandeja de avisos. */
function migrateP07(conn: Database.Database) {
  conn.exec(`
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  provider TEXT NOT NULL CHECK (provider IN ('manual','mercadopago')),
  provider_payment_id TEXT NOT NULL UNIQUE,
  amount INTEGER NOT NULL,
  actor_kind TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS payments_no_update BEFORE UPDATE ON payments BEGIN SELECT RAISE(ABORT, 'pagos: solo agregar'); END;
CREATE TRIGGER IF NOT EXISTS payments_no_delete BEFORE DELETE ON payments BEGIN SELECT RAISE(ABORT, 'pagos: solo agregar'); END;
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY,
  order_id INTEGER REFERENCES orders(id),
  kind TEXT NOT NULL,
  event_key TEXT NOT NULL UNIQUE,
  channel TEXT NOT NULL DEFAULT 'manual',
  to_phone TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente','enviado','descartado')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  handled_at TEXT,
  handled_by TEXT
);
CREATE INDEX IF NOT EXISTS notifications_status ON notifications(status, id);`);
}

/** P06: consentimiento con versión, número de factura manual (gancho DIF-07) y reclamos (DEV-01, mínimo). */
function migrateP06(conn: Database.Database) {
  const cols = new Set((conn.prepare("PRAGMA table_info(orders)").all() as { name: string }[]).map((c) => c.name));
  for (const [name, def] of [["terms_version", "TEXT"], ["consent_at", "TEXT"], ["invoice_number", "TEXT"]])
    if (!cols.has(name)) conn.exec(`ALTER TABLE orders ADD COLUMN ${name} ${def}`);
  conn.exec(`
CREATE TABLE IF NOT EXISTS claims (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  order_id INTEGER REFERENCES orders(id),
  item_id INTEGER REFERENCES order_items(id),
  kind TEXT NOT NULL CHECK (kind IN ('arrepentimiento','calidad','faltante','equivocado','otro')),
  qty REAL,
  reason TEXT NOT NULL DEFAULT '',
  photo_key TEXT,
  status TEXT NOT NULL DEFAULT 'abierto' CHECK (status IN ('abierto','aprobado','rechazado','resuelto')),
  resolution TEXT CHECK (resolution IS NULL OR resolution IN ('saldo','reposicion','reembolso')),
  amount INTEGER,
  submitted_number TEXT,
  submitted_phone TEXT,
  ip_hash TEXT,
  created_by TEXT NOT NULL,
  resolved_by TEXT,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS claims_ip_created ON claims(ip_hash, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS orders_invoice_number ON orders(invoice_number) WHERE invoice_number IS NOT NULL;`);
}

/** P05: idempotencia, límites, sustitución y vencimiento del checkout (FO §5, §6.6). */
function migrateP05(conn: Database.Database) {
  const cols = new Set((conn.prepare("PRAGMA table_info(orders)").all() as { name: string }[]).map((c) => c.name));
  const add = (name: string, def: string) => {
    if (!cols.has(name)) conn.exec(`ALTER TABLE orders ADD COLUMN ${name} ${def}`);
  };
  add("checkout_key", "TEXT");
  add("payload_hash", "TEXT");
  add("ip_hash", "TEXT");
  add("substitution", "TEXT NOT NULL DEFAULT 'reintegrar'");
  add("expires_at", "TEXT");
  conn.exec(`
CREATE UNIQUE INDEX IF NOT EXISTS orders_checkout_key ON orders(checkout_key) WHERE checkout_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS orders_ip_created ON orders(ip_hash, created_at);
CREATE INDEX IF NOT EXISTS orders_customer_created ON orders(customer_id, created_at);`);
}

/** P03: usuarios del back office y sesiones revocables (FO §6.8–§6.9). En sessions se guarda solo el hash del token. */
function migrateP03(conn: Database.Database) {
  conn.exec(`
CREATE TABLE IF NOT EXISTS staff (
  id INTEGER PRIMARY KEY,
  login TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','armador','repartidor')),
  pass_hash TEXT NOT NULL,
  pin_hash TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES staff(id),
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS sessions_staff ON sessions(staff_id);`);
}

/**
 * P02: máquina de estados y libro inmutable (FO §1, §6.3, §6.11).
 * - `pendiente_pago` pasa a `creado`; cada pedido viejo recibe un evento inicial con actor «legado».
 * - order_events y audit_log: solo se agregan filas. credits también (triggers que abortan UPDATE/DELETE).
 * - orders.status solo cambia si la última fila de order_events del pedido lleva a ese estado:
 *   un UPDATE directo, sin pasar por transition(), falla en la base.
 */
function migrateP02(conn: Database.Database) {
  conn.exec(`
CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_kind TEXT NOT NULL CHECK (actor_kind IN ('cliente','staff','sistema','webhook','legado')),
  actor_id TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS order_events_order ON order_events(order_id, id);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY,
  actor_kind TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);`);
  const cr = (conn.prepare("PRAGMA table_info(credits)").all() as { name: string }[]).map((c) => c.name);
  if (!cr.includes("actor_kind")) conn.exec("ALTER TABLE credits ADD COLUMN actor_kind TEXT NOT NULL DEFAULT 'legado'");
  if (!cr.includes("actor_id")) conn.exec("ALTER TABLE credits ADD COLUMN actor_id TEXT NOT NULL DEFAULT 'legado'");
  if (!cr.includes("op_key")) conn.exec("ALTER TABLE credits ADD COLUMN op_key TEXT");
  conn.exec("CREATE UNIQUE INDEX IF NOT EXISTS credits_op_key ON credits(op_key) WHERE op_key IS NOT NULL");

  conn.transaction(() => {
    conn.exec("DROP TRIGGER IF EXISTS orders_status_guard");
    const legacy = conn.prepare("SELECT id, status FROM orders WHERE id NOT IN (SELECT order_id FROM order_events)").all() as {
      id: number;
      status: string;
    }[];
    const ev = conn.prepare(
      "INSERT INTO order_events (order_id, from_status, to_status, actor_kind, actor_id, reason) VALUES (?,NULL,?,'legado','legado','estado previo a P02')",
    );
    for (const o of legacy) {
      const st = o.status === "pendiente_pago" ? "creado" : o.status;
      if (st !== o.status) conn.prepare("UPDATE orders SET status = ? WHERE id = ?").run(st, o.id);
      ev.run(o.id, st);
    }
  })();

  const states = "'creado','pagado','confirmado','en_armado','armado','en_reparto','entregado','fallido','reprogramado','cancelado'";
  conn.exec(`
CREATE TRIGGER IF NOT EXISTS orders_status_guard BEFORE UPDATE OF status ON orders
WHEN NEW.status IS NOT OLD.status
BEGIN
  SELECT RAISE(ABORT, 'estado inválido') WHERE NEW.status NOT IN (${states});
  SELECT RAISE(ABORT, 'cambio de estado sin evento: usar transition()')
  WHERE NOT EXISTS (
    SELECT 1 FROM order_events e WHERE e.order_id = NEW.id AND e.to_status = NEW.status AND e.from_status IS OLD.status
      AND e.id = (SELECT MAX(id) FROM order_events WHERE order_id = NEW.id)
  );
END;
CREATE TRIGGER IF NOT EXISTS order_events_no_update BEFORE UPDATE ON order_events BEGIN SELECT RAISE(ABORT, 'order_events es de solo agregar'); END;
CREATE TRIGGER IF NOT EXISTS order_events_no_delete BEFORE DELETE ON order_events BEGIN SELECT RAISE(ABORT, 'order_events es de solo agregar'); END;
CREATE TRIGGER IF NOT EXISTS audit_log_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log es de solo agregar'); END;
CREATE TRIGGER IF NOT EXISTS audit_log_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log es de solo agregar'); END;
CREATE TRIGGER IF NOT EXISTS credits_no_update BEFORE UPDATE ON credits BEGIN SELECT RAISE(ABORT, 'credits es un libro: agregar una fila que compense'); END;
CREATE TRIGGER IF NOT EXISTS credits_no_delete BEFORE DELETE ON credits BEGIN SELECT RAISE(ABORT, 'credits es un libro: agregar una fila que compense'); END;`);
}

/**
 * Agrega los productos nuevos del catálogo y actualiza nombre, categoría, orden y presentación.
 * Precio, proveedor, bulto y activo no se tocan: los maneja el back office.
 */
function syncCatalog(conn: Database.Database) {
  const up = conn.prepare(
    `INSERT INTO products (slug,name,category,unit,step,est_kg,bulto_qty,bulto_label,presentation,storage,supplier,price,sort)
     VALUES (@slug,@name,@category,@unit,@step,@est_kg,@bulto_qty,@bulto_label,@presentation,@storage,@supplier,@price,@sort)
     ON CONFLICT(slug) DO UPDATE SET name=excluded.name, category=excluded.category, sort=excluded.sort,
       presentation=excluded.presentation`,
  );
  conn.transaction(() => SEED_PRODUCTS.forEach((p) => up.run(p)))();
}

export function db(): Database.Database {
  if (g.__verduDb) return g.__verduDb;
  const file = process.env.DB_PATH ?? path.join(process.cwd(), "data", "verdu.db");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const conn = new Database(file);
  conn.pragma("journal_mode = WAL");
  conn.pragma("foreign_keys = ON");
  conn.exec(SCHEMA);
  migrate(conn);
  syncCatalog(conn);
  backfillShapes(conn);
  g.__verduDb = conn;
  return conn;
}
