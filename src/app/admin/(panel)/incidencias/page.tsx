import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { customerHistory, listClaims, openIncidents } from "@/lib/claims";
import { money } from "@/lib/format";
import { resolveClaimAction } from "../../actions";

// Arrepentimientos (P06) y reclamos con resolución (P17). La pantalla completa con fotos e historial es P18 (DEV-08).
export default async function ClaimsPage(props: { searchParams: Promise<{ error?: string }> }) {
  await requireAdmin();
  const claims = listClaims();
  const error = (await props.searchParams).error;
  const { failed, shortages } = openIncidents();
  return (
    <>
      <h1>Incidencias</h1>
      <p className="muted">
        Pedidos de arrepentimiento y reclamos. Si el número y el teléfono coinciden con un pedido, aparece el enlace;
        si no, contactá a la persona por el teléfono que dejó.
      </p>
      {error && (
        <p className="card small" role="alert" data-testid="claim-error">
          No se pudo: {error.slice(0, 200)}
        </p>
      )}
      <div className="card tw">
        <table>
          <thead>
            <tr>
              <th>Trámite</th>
              <th>Tipo</th>
              <th>Pedido</th>
              <th>Teléfono</th>
              <th>Comentario</th>
              <th>Estado</th>
            </tr>
          </thead>
          <tbody>
            {claims.map((c) => (
              <tr key={c.id} data-testid={`claim-${c.code}`}>
                <td className="num">{c.code}</td>
                <td>{c.kind}</td>
                <td>
                  {c.order_id ? <Link href={`/admin/pedidos/${c.order_id}`}>{c.order_number}</Link> : <span className="muted">{c.submitted_number} (no coincide)</span>}
                </td>
                <td className="small">{c.submitted_phone}</td>
                <td className="small">
                  {c.product && <b>{c.product}{c.qty ? ` × ${c.qty}` : ""} · {money(c.amount ?? 0)}. </b>}
                  {c.reason || "—"}
                  {c.customer_id && c.status === "abierto" && (() => {
                    const h = customerHistory(c.customer_id);
                    return (
                      <div className="muted" data-testid={`history-${c.code}`}>
                        Cliente: {h.delivered} entregado(s) · reclamos {h.claims.map((x) => `${x.status} ${x.n}`).join(", ") || "ninguno"} · acreditado por reclamos {money(h.credited)}
                      </div>
                    );
                  })()}
                  {c.resolution_note && <div className="muted">Nota: {c.resolution_note}</div>}
                </td>
                <td>
                  <span data-testid="claim-status">{c.status}</span>
                  {c.resolution && <div className="small muted">{c.resolution}{c.auto ? " (automático)" : ""}{c.replacement_number ? ` → ${c.replacement_number}` : ""}</div>}
                  {c.status === "abierto" && c.kind !== "arrepentimiento" && (
                    <div className="stack" style={{ marginTop: 6 }}>
                      <form action={resolveClaimAction} className="inline" style={{ flexWrap: "wrap" }}>
                        <input type="hidden" name="claim" value={c.id} />
                        <input name="note" placeholder="Motivo (obligatorio para rechazar)" aria-label={`Motivo de ${c.code}`} />
                        <button className="btn small" name="do" value="saldo">Aprobar: saldo</button>
                        <button className="btn small ghost" name="do" value="reposicion">Aprobar: reposición</button>
                        <button className="btn small warn" name="do" value="rechazar">Rechazar</button>
                      </form>
                      <form action={resolveClaimAction} className="inline">
                        <input type="hidden" name="claim" value={c.id} />
                        <input name="receipt" placeholder="N° de transferencia" aria-label={`Comprobante de ${c.code}`} />
                        <button className="btn small ghost" name="do" value="devolver">Devolví por transferencia</button>
                      </form>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {claims.length === 0 && <p className="muted">No hay reclamos.</p>}
      </div>
      <p className="small muted">Cada resolución deja el mensaje listo en Avisos para mandarlo por WhatsApp.</p>
      <h2 style={{ fontSize: 18, marginTop: 24 }}>Entregas fallidas</h2>
      <div className="card tw" data-testid="failed-list">
        <table>
          <tbody>
            {failed.map((f) => (
              <tr key={f.id}>
                <td><Link href={`/admin/pedidos/${f.id}`}>{f.number}</Link></td>
                <td className="small">{f.delivery_date}</td>
                <td className="small">{f.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {failed.length === 0 && <p className="muted small">Ninguna.</p>}
      </div>
      <h2 style={{ fontSize: 18, marginTop: 24 }}>Faltantes y reemplazos del armado</h2>
      <div className="card tw" data-testid="shortage-list">
        <table>
          <tbody>
            {shortages.map((x, i) => (
              <tr key={i}>
                <td><Link href={`/admin/pedidos/${x.id}`}>{x.number}</Link></td>
                <td>{x.name} × {x.qty}</td>
                <td className="small">{x.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {shortages.length === 0 && <p className="muted small">Ninguno.</p>}
      </div>
    </>
  );
}
