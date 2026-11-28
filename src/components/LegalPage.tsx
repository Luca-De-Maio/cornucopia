import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { TERMS_VERSION, legalMissing } from "@/lib/legal";

/** Marco común de las páginas legales. Mientras falte el texto profesional, lo dice arriba de todo. */
export default function LegalPage(props: { title: string; children: React.ReactNode }) {
  const missing = legalMissing();
  return (
    <>
      <SiteHeader ticker={false} />
      <main className="wrap legal" style={{ paddingTop: 24, paddingBottom: 64, maxWidth: 760 }}>
        <h1>{props.title}</h1>
        <p className="card small" role="note" data-testid="legal-draft">
          Borrador del {TERMS_VERSION.replace("borrador-", "")}, pendiente de revisión profesional.
          {missing.length > 0 && <> Falta confirmar: {missing.join(", ")}.</>}
        </p>
        {props.children}
      </main>
      <SiteFooter />
    </>
  );
}
