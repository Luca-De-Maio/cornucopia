// Registro de funciones diferidas (OPERACION-Y-POSVENTA §6, DIF-*).
// Todas están APAGADAS por defecto. Encender un flag no construye la función: además hace falta un handler
// real registrado en código, revisado en su propio PR. Con el flag apagado o sin handler, la ruta responde 404.

export const FUTURE_FEATURES = {
  seguimiento: { id: "DIF-01", flag: "FEATURE_DIF_01" },
  gps: { id: "DIF-02", flag: "FEATURE_DIF_02" },
  whatsapp: { id: "DIF-03", flag: "FEATURE_DIF_03" },
  trafico: { id: "DIF-04", flag: "FEATURE_DIF_04" },
  multivehiculo: { id: "DIF-05", flag: "FEATURE_DIF_05" },
  "reembolso-mp": { id: "DIF-06", flag: "FEATURE_DIF_06" },
  "factura-arca": { id: "DIF-07", flag: "FEATURE_DIF_07" },
  balanza: { id: "DIF-08", flag: "FEATURE_DIF_08" },
  encuesta: { id: "DIF-09", flag: "FEATURE_DIF_09" },
  vision: { id: "DIF-10", flag: "FEATURE_DIF_10" },
} as const;

export type FutureSlug = keyof typeof FUTURE_FEATURES;
export type FutureHandler = (req: Request) => Response | Promise<Response>;
type Env = Record<string, string | undefined>;

/** Un flag cuenta como encendido solo con el valor exacto "1". Cualquier otra cosa es apagado. */
export function isEnabled(slug: string, env: Env): boolean {
  const f = (FUTURE_FEATURES as Record<string, { flag: string } | undefined>)[slug];
  return !!f && env[f.flag] === "1";
}

const notFound = () => new Response("Not Found", { status: 404, headers: { "cache-control": "no-store" } });

/**
 * Despacha una ruta reservada /api/futuro/<slug>. 404 uniforme si el slug no existe, el flag está apagado
 * o no hay handler: no revela qué funciones existen ni si un id es válido.
 */
export async function dispatchFuture(
  slug: string,
  req: Request,
  env: Env,
  handlers: Partial<Record<FutureSlug, FutureHandler>>,
): Promise<Response> {
  if (!isEnabled(slug, env)) return notFound();
  const h = handlers[slug as FutureSlug];
  if (!h) return notFound();
  return h(req);
}

/** Handlers reales de funciones diferidas. Vacío a propósito: ninguna función DIF está construida. */
export const FUTURE_HANDLERS: Partial<Record<FutureSlug, FutureHandler>> = {};
