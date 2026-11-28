import Link from "next/link";
import LegalPage from "@/components/LegalPage";
import { BRAND, CUTOFF_HOUR, MIN_ORDER, PAY_WINDOW_HOURS, SHIPPING_UNDER_MIN, WEIGHT_TOLERANCE } from "@/lib/config";
import { money } from "@/lib/format";
import { LEGAL, show } from "@/lib/legal";

export const metadata = { title: "Términos" };

export default function TermsPage() {
  return (
    <LegalPage title="Términos y condiciones">
      <h2>Quién vende</h2>
      <p>
        {BRAND}. Titular: {show(LEGAL.titular)}. CUIT: {show(LEGAL.cuit)}. Domicilio: {show(LEGAL.domicilio)}. Contacto:{" "}
        {show(LEGAL.email)}.
      </p>
      <h2>Cómo funciona un pedido</h2>
      <ul>
        <li>Los pedidos cierran a las {CUTOFF_HOUR} h del día anterior a la entrega.</li>
        <li>
          Un pedido sin pagar se cancela solo a las {PAY_WINDOW_HOURS} h de hecho, o al cierre si llega antes.
        </li>
        <li>
          Los productos por kilo se pesan al armar. El precio final puede cambiar hasta un {Math.round(WEIGHT_TOLERANCE * 100)} %
          por el peso real; la diferencia queda como saldo a favor o a pagar en el próximo pedido.
        </li>
        <li>
          Pedido mínimo sin costo de envío: {money(MIN_ORDER)}. Por debajo, el envío cuesta {money(SHIPPING_UNDER_MIN)}.
        </li>
        <li>Si falta un producto, hacemos lo que elegiste en el checkout: reemplazarlo por uno parecido o devolverte la plata.</li>
      </ul>
      <h2>Garantía de calidad</h2>
      <p>Si un producto no cumple, mandanos una foto dentro de las 24 h de recibido y te devolvemos lo que pagaste por él.</p>
      <h2>Arrepentimiento</h2>
      <p>
        Podés pedir la revocación de la compra desde el <Link href="/arrepentimiento">botón de arrepentimiento</Link>. El
        alcance para productos frescos está en revisión con un profesional.
      </p>
    </LegalPage>
  );
}
