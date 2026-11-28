import Link from "next/link";
import { BRAND, WHATSAPP } from "@/lib/config";

export default function SiteFooter() {
  const wa = WHATSAPP ? `https://wa.me/${WHATSAPP}` : "";
  return (
    <footer className="site-foot">
      <div className="frame">
        <div className="foot-grid">
          <div>
            <h2>Lo que entra cada semana, directo a tu WhatsApp</h2>
            {wa ? (
              <a className="foot-cta" href={`${wa}?text=${encodeURIComponent("Hola! Quiero recibir la lista de la semana.")}`}>
                Quiero la lista <span aria-hidden="true">→</span>
              </a>
            ) : (
              <span className="foot-cta muted-dark">WhatsApp: próximamente</span>
            )}
            <div className="social">
              <a href="https://www.instagram.com/" target="_blank" rel="noreferrer">
                Instagram
              </a>
            </div>
          </div>
          <nav aria-label="Información">
            <b>Info</b>
            <Link href="/#como-funciona">Cómo funciona</Link>
            <Link href="/#garantia">Garantía</Link>
            <Link href="/#tienda">Precios</Link>
          </nav>
          <nav aria-label="Nosotros">
            <b>Nosotros</b>
            <Link href="/#empresas">Empresas</Link>
            <Link href="/#canasta">Canasta para dos</Link>
            {wa && <a href={wa}>Contacto</a>}
          </nav>
          <nav aria-label="Legales">
            <b>Legales</b>
            <Link href="/terminos">Términos</Link>
            <Link href="/privacidad">Privacidad</Link>
            <Link href="/arrepentimiento" data-testid="boton-arrepentimiento">
              Botón de arrepentimiento
            </Link>
          </nav>
        </div>
        <div className="foot-bottom">
          <span>
            © {new Date().getFullYear()} {BRAND}
          </span>
          <span>Precios por kilo aproximados: se ajustan al pesar</span>
          <span>Reparto los jueves en Palermo y alrededores</span>
          <a href="/productos/CREDITOS.md">Créditos de las fotos</a>
        </div>
      </div>
    </footer>
  );
}
