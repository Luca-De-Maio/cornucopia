import { DM_Mono, Inter_Tight, Newsreader } from "next/font/google";

/** Títulos y texto: grotesca apretada, en mayúsculas para los títulos (estilo de las tiendas de producto europeas). */
export const display = Inter_Tight({ subsets: ["latin"], variable: "--f-display", display: "swap" });
export const body = display;
/** Acento en serif, para una frase por sección. */
export const serif = Newsreader({ subsets: ["latin"], variable: "--f-serif", style: ["normal", "italic"], display: "swap" });
/** Números del back office. */
export const mono = DM_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--f-mono", display: "swap" });
