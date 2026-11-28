// Datos del responsable y versión de los textos legales (P06).
// No se inventan: CUIT, titular y domicilio salen de variables de entorno que carga Luca cuando el contador los confirme.
export const TERMS_VERSION = "borrador-2026-11-27";

export const LEGAL = {
  titular: process.env.LEGAL_TITULAR ?? "",
  cuit: process.env.LEGAL_CUIT ?? "",
  domicilio: process.env.LEGAL_DOMICILIO ?? "",
  email: process.env.LEGAL_EMAIL ?? "",
};

/** Falta algún dato del responsable: las páginas lo muestran como pendiente, sin rellenar con nada inventado. */
export function legalMissing(): string[] {
  const names: Record<keyof typeof LEGAL, string> = { titular: "titular", cuit: "CUIT", domicilio: "domicilio", email: "correo de contacto" };
  return (Object.keys(LEGAL) as (keyof typeof LEGAL)[]).filter((k) => !LEGAL[k].trim()).map((k) => names[k]);
}

export const show = (v: string) => v.trim() || "[pendiente de confirmar]";
