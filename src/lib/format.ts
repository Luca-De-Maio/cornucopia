import type { Unit } from "./types";

export function money(n: number): string {
  const s = Math.abs(Math.round(n)).toLocaleString("es-AR");
  return (n < 0 ? "−$" : "$") + s;
}

export function qtyLabel(qty: number, unit: Unit): string {
  const n = qty.toLocaleString("es-AR", { maximumFractionDigits: 2 });
  if (unit === "kg") return `${n} kg`;
  if (unit === "maple") return qty === 1 ? "1 maple" : `${n} maples`;
  return qty === 1 ? "1 unidad" : `${n} unidades`;
}

export function unitShort(unit: Unit): string {
  return unit === "kg" ? "kg" : unit === "maple" ? "maple" : "u.";
}

const DAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** "2026-12-03" → "jueves 3 de diciembre" */
export function dateLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${DAYS[dt.getUTCDay()]} ${d} de ${MONTHS[m - 1]}`;
}
