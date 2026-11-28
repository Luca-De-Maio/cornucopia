import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { listOrders, pendingNotices } from "@/lib/data";
import { money } from "@/lib/format";
import { deliveryDates } from "@/lib/logic";
import { noticeAction } from "../../actions";

// Bandeja de avisos (P07). Nada se manda solo: «Abrir en WhatsApp» abre el chat con el texto listo y lo marca enviado.
export default async function NoticesPage() {
  await requireAdmin();
  const notices = pendingNotices();
  const unpaid = deliveryDates(new Date()).flatMap((d) => listOrders(d).filter((o) => o.status === "creado"));
  return (
    <>
      <h1>Avisos</h1>
      <p className="muted">
        Cada cambio de estado deja acá el mensaje para el cliente. Revisalo, abrilo en WhatsApp y mandalo. Si no corresponde,
        descartalo.
      </p>
      <section className="card" style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 18 }}>Cobros pendientes</h2>
        {unpaid.length === 0 ? (
          <p className="muted small">No hay pedidos sin pagar.</p>
        ) : (
          <ul className="small" data-testid="unpaid-list">
            {unpaid.map((o) => (
              <li key={o.id}>
                <Link href={`/admin/pedidos/${o.id}`}>{o.number}</Link> · {money(o.total)} · vence{" "}
                {o.expires_at
                  ? new Date(o.expires_at).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", weekday: "short", hour: "2-digit", minute: "2-digit" })
                  : "al cierre"}
              </li>
            ))}
          </ul>
        )}
      </section>
      {notices.map((n) => (
        <form action={noticeAction} key={n.id} className="card stack" style={{ marginBottom: 12 }} data-testid={`notice-${n.number}-${n.kind}`}>
          <input type="hidden" name="id" value={n.id} />
          <input type="hidden" name="back" value="/admin/avisos" />
          <span className="small muted">
            {n.number ?? "—"} · {n.kind} · {n.to_phone}
          </span>
          <textarea readOnly rows={2} defaultValue={n.body} aria-label={`Mensaje ${n.number} ${n.kind}`} />
          <span className="inline">
            <button className="btn small">Abrir en WhatsApp</button>
            <button className="btn small ghost" name="do" value="descartar">
              Descartar
            </button>
          </span>
        </form>
      ))}
      {notices.length === 0 && <p className="muted">No hay avisos pendientes.</p>}
    </>
  );
}
