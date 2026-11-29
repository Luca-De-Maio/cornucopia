import Link from "next/link";
import { BRAND } from "@/lib/config";
import CornucopiaMark from "./CornucopiaMark";

/** Encabezado: logo a la izquierda, secciones al centro, pedido a la derecha. `ticker` queda por compatibilidad. */
export default function SiteHeader(_: { ticker?: boolean } = {}) {
  return (
    <header className="site-top">
      <div className="frame">
        <Link href="/" className="logo" aria-label={`${BRAND}, inicio`}>
          <CornucopiaMark />
          <span>{BRAND}</span>
        </Link>
        <nav className="site-nav" aria-label="Secciones">
          <Link href="/#tienda">Tienda</Link>
          <Link href="/#canasta">Canasta</Link>
          <Link href="/#como-funciona">Cómo funciona</Link>
          <Link href="/#empresas">Empresas</Link>
        </nav>
        <Link href="/checkout" className="bag" aria-label="Ver mi pedido">
          <svg viewBox="0 0 26 30" width="26" height="30" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <rect x="1.5" y="8.5" width="23" height="20" />
            <path d="M8 8.5V6a5 5 0 0 1 10 0v2.5" />
          </svg>
        </Link>
      </div>
    </header>
  );
}
