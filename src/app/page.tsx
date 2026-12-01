import fs from "node:fs";
import path from "node:path";
import Image from "next/image";
import Shop from "@/components/Shop";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { CUTOFF_HOUR, WHATSAPP } from "@/lib/config";
import { chatEnabled } from "@/lib/chat";
import { canasta, listProducts } from "@/lib/data";
import { dateLabel } from "@/lib/format";
import { deliveryDates } from "@/lib/logic";
import hero from "../../public/img/mercado.jpg";

export const dynamic = "force-dynamic";

/** Productos con foto propia en public/productos/<slug>.jpg. */
function photos(): string[] {
  try {
    return fs
      .readdirSync(path.join(process.cwd(), "public", "productos"))
      .filter((f) => f.endsWith(".jpg"))
      .map((f) => f.slice(0, -4));
  } catch {
    return [];
  }
}

function dayBefore(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return dateLabel(new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10)).split(" ")[0];
}

const Arrow = () => (
  <svg width="17" height="17" viewBox="0 0 17 17" fill="none" stroke="currentColor" aria-hidden="true">
    <path d="m8.34 4.5 4 4-4 4M12.34 8.5h-10" />
  </svg>
);

export default function Home() {
  const next = deliveryDates(new Date(), 1)[0];

  return (
    <>
      <SiteHeader />
      <main>
        {/* Portada: foto a sangre con el título encima */}
        <section className="frame">
          <div className="feature hero">
            <Image src={hero} alt="Cajones de tomates, zanahorias, pepinos y repollos en el mercado" priority fill sizes="100vw" />
            <div className="feature-copy">
              <p className="kicker">Comprado esta madrugada en el Mercado Central</p>
              <h1>Verdura elegida a mano</h1>
              <a href="#tienda" className="btn line light">
                Armá tu pedido <Arrow />
              </a>
              {next && (
                <p className="next">
                  Próximo reparto: {dateLabel(next)} · pedidos hasta el {dayBefore(next)} a las {CUTOFF_HOUR} h
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Frase de marca sobre verde cítrico */}
        <section className="frame">
          <div className="statement">
            <h2>
              Elegimos cada pieza
              <span className="serif">como para tu casa</span>
            </h2>
            <svg className="squiggle" viewBox="0 0 340 8" aria-hidden="true">
              <path d="M2 5c40-2 90-3 150-2.5S280 4 338 3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            <a href="#como-funciona" className="btn line">
              Cómo funciona
            </a>
          </div>
        </section>

        <section className="frame" id="tienda">
          <Shop products={listProducts()} canasta={canasta()} photos={photos()} chat={chatEnabled()} />
        </section>

        {/* Garantía, en bloque de texto */}
        <section className="frame manifesto" id="garantia" aria-labelledby="garantia-t">
          <h2 id="garantia-t">Calidad premium o te devolvemos el 100 % de tu dinero.</h2>
          <p>
            Si un producto no llega como lo elegirías vos (golpeado, pasado o fuera de punto), mandanos una foto por WhatsApp
            dentro de las 24 h y te devolvemos el 100 % de lo que pagaste por él.
          </p>
          <p>Sin vueltas y sin tener que devolverlo. Si preferís, te lo reponemos en el próximo reparto.</p>
          <p>Antes de salir, te mandamos la foto de tu pedido armado.</p>
          <a href="#tienda" className="btn line">
            Hacer mi pedido
          </a>
        </section>

        {/* Cómo funciona: tres columnas sobre verde cítrico */}
        <section className="citrus-band" id="como-funciona">
          <div className="frame three">
            <div>
              <svg viewBox="0 0 48 64" aria-hidden="true">
                <rect x="6" y="2" width="36" height="60" rx="7" />
                <rect x="13" y="12" width="22" height="4" fill="#e9fb63" />
                <rect x="13" y="22" width="22" height="4" fill="#e9fb63" />
                <rect x="13" y="32" width="14" height="4" fill="#e9fb63" />
              </svg>
              <h3>Pedís hasta las {CUTOFF_HOUR} h</h3>
              <p>Desde el celu, en dos minutos. Elegís verdura por verdura, o sumás la canasta para dos y la ajustás a tu gusto.</p>
              <a href="#tienda" className="link">
                Ver la tienda
              </a>
            </div>
            <div>
              <svg viewBox="0 0 48 64" aria-hidden="true">
                <path d="M24 2C12.4 2 4 10.6 4 22c0 15 20 40 20 40s20-25 20-40C44 10.6 35.6 2 24 2Z" />
                <circle cx="24" cy="22" r="7" fill="#e9fb63" />
              </svg>
              <h3>Compramos de madrugada</h3>
              <p>Vamos al Mercado Central con la lista exacta de los pedidos. Sin stock viejo ni cámaras de semanas.</p>
              <a href="#garantia" className="link">
                Nuestra garantía
              </a>
            </div>
            <div>
              <svg viewBox="0 0 64 64" aria-hidden="true">
                <circle cx="32" cy="32" r="29" />
                <path d="M32 14v18l12 8" fill="none" stroke="#e9fb63" strokeWidth="5" strokeLinecap="round" />
              </svg>
              <h3>Llega en tu ventana</h3>
              <p>Elegís un horario de 2 horas. Antes de salir te mandamos la foto de tu pedido armado.</p>
              <a href="#canasta" className="link">
                Canasta para dos
              </a>
            </div>
          </div>
        </section>

        {/* Empresas */}
        <section className="frame" id="empresas">
          <div className="dark-feature">
            <p className="kicker">Para empresas</p>
            <h2>Llevamos la verdura a tu oficina</h2>
            <p>
              Precio especial para el equipo y todos los pedidos juntos en la oficina, el día de reparto. A la empresa no le
              cuesta nada.
            </p>
            {WHATSAPP ? (
              <a
                className="btn line light"
                href={`https://wa.me/${WHATSAPP}?text=${encodeURIComponent("Hola! Quiero info del convenio para empresas.")}`}
              >
                Quiero el convenio <Arrow />
              </a>
            ) : (
              <span className="kicker">Escribinos por WhatsApp (próximamente)</span>
            )}
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
