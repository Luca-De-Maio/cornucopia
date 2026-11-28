import LegalPage from "@/components/LegalPage";
import { LEGAL, show } from "@/lib/legal";

export const metadata = { title: "Privacidad" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Política de privacidad">
      <h2>Qué datos guardamos</h2>
      <ul>
        <li>Nombre, teléfono y dirección de entrega, para armar y entregar el pedido.</li>
        <li>Lo que pediste, lo que pagaste y tu saldo a favor.</li>
        <li>Un código derivado de tu conexión (no la dirección IP), solo para frenar abusos del formulario.</li>
      </ul>
      <h2>Para qué los usamos</h2>
      <p>
        Solo para tu pedido: armarlo, avisarte y entregarlo. No los vendemos ni los compartimos con terceros para publicidad.
        La etiqueta de la bolsa lleva nombre, dirección y ventana horaria; no lleva tu teléfono ni el monto.
      </p>
      <h2>Quién los ve</h2>
      <p>
        Las personas del equipo, cada una con su usuario: quien arma ve el número de pedido y los productos; quien reparte
        ve la dirección del día.
      </p>
      <h2>Tus derechos</h2>
      <p>
        Podés pedir ver, corregir o borrar tus datos (Ley 25.326) escribiendo a {show(LEGAL.email)}. Responsable de la base:{" "}
        {show(LEGAL.titular)}.
      </p>
    </LegalPage>
  );
}
