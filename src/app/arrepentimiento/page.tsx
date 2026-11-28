import LegalPage from "@/components/LegalPage";
import WithdrawalForm from "@/components/WithdrawalForm";

export const metadata = { title: "Botón de arrepentimiento" };
export const dynamic = "force-dynamic";

export default function WithdrawalPage() {
  return (
    <LegalPage title="Botón de arrepentimiento">
      <p>
        Si querés revocar una compra, completá el formulario. Te damos un código de trámite y una persona del equipo te
        contacta. Pedirlo no cancela el pedido automáticamente: lo revisamos con vos.
      </p>
      <WithdrawalForm />
    </LegalPage>
  );
}
