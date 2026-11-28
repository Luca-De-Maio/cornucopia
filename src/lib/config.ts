// Reglas del negocio en un solo lugar. Cambiar acá, no en las páginas.

export const BRAND = process.env.NEXT_PUBLIC_BRAND ?? "Verdulería";

/** Pedido mínimo para envío gratis, en pesos. */
export const MIN_ORDER = 30_000;
/** Envío que se cobra si el pedido queda abajo del mínimo. */
export const SHIPPING_UNDER_MIN = 4_500;

/** Días de reparto (0 = domingo … 6 = sábado). Arrancamos con un solo día lleno. */
export const DELIVERY_WEEKDAYS = [4]; // jueves
/** Los pedidos cierran a esta hora del día anterior al reparto (hora de Argentina). */
export const CUTOFF_HOUR = 21;
/** Pedidos por día de entrega (cupo). Se cambia con DAY_CAPACITY. */
export const DAY_CAPACITY = Number(process.env.DAY_CAPACITY ?? 40);
/** Un pedido sin pagar vence a las 2 h o al cierre, lo que pase antes. */
export const PAY_WINDOW_HOURS = 2;
/** Límites de checkout (FO §6.6). */
export const MAX_ORDERS_PER_PHONE_DAY = 5;
export const MAX_ORDERS_PER_IP_HOUR = 20;
/** El link público deja de funcionar 30 días después de entregado. */
export const PUBLIC_LINK_DAYS = 30;
/** Agregados por pedido (AGR-04) [supuesto]. */
export const MAX_ADDONS = 3;
export const SUBSTITUTIONS = { reintegrar: "No reemplazar y devolver la plata", reemplazar: "Reemplazar por uno parecido" } as const;
export type Substitution = keyof typeof SUBSTITUTIONS;
export const WINDOWS = ["15 a 17 h", "17 a 19 h", "19 a 21 h"];
export const ZONES = ["Palermo", "Colegiales", "Villa Crespo", "Belgrano", "Recoleta", "Oficina (convenio)"];

/** Diferencia máxima de peso que se le cobra al cliente (el resto lo absorbemos). */
export const WEIGHT_TOLERANCE = 0.1;

export const PAYMENT_METHODS = {
  mercadopago: "Mercado Pago",
  transferencia: "Transferencia",
} as const;
export type PaymentMethod = keyof typeof PAYMENT_METHODS;

/** WhatsApp del negocio, solo números con código de país (ej. 5491100000000). */
export const WHATSAPP = process.env.NEXT_PUBLIC_WHATSAPP ?? "";

/** Estados del pedido (FO §1). Los cambios pasan solo por `transition()` en src/lib/orders.ts. */
export const STATUSES = {
  creado: "Sin pagar",
  pagado: "Pagado",
  confirmado: "Confirmado",
  en_armado: "Armando",
  armado: "Armado",
  en_reparto: "En camino",
  entregado: "Entregado",
  fallido: "Entrega fallida",
  reprogramado: "Reprogramado",
  cancelado: "Cancelado",
} as const;
export type Status = keyof typeof STATUSES;

/** Contenedores del armado (FO §3.1) [supuesto hasta cotizar y medir]. Decisión d08: caja de 12 kg y frío en diciembre. */
export const CONTAINERS = {
  ambiente: { label: "Caja", liters: 30, fill: 0.8, maxKg: 12 },
  frio: { label: "Frío", liters: 20, fill: 0.8, maxKg: 8 },
} as const;
export type BagKind = keyof typeof CONTAINERS;
/** Versión del modelo de bolsas: se guarda en cada bolsa para calibrar después (FO §7). */
export const BAG_MODEL = "v0-2026-11-26";
/** Litros a granel del maple de 30 huevos [supuesto]. */
export const LITERS_PER_MAPLE = 8;
