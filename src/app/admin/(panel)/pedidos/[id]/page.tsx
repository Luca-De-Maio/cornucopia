import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { PAYMENT_METHODS, STATUSES, SUBSTITUTIONS } from "@/lib/config";
import { getOrder } from "@/lib/data";
import { dateLabel, money, qtyLabel } from "@/lib/format";
import { nextFor, orderEvents } from "@/lib/orders";
import { orderPayments } from "@/lib/payments";
import { orderCharges } from "@/lib/reajuste";
import { canAddOn, childOrders, listProducts, pendingNotices } from "@/lib/data";
import { adminAddOnAction, invoiceAction, noticeAction, payChargeAction, reissueChargeAction, transitionAction, verifyCustomerAction } from "../../../actions";

export default async function OrderDetail(props: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  await requireAdmin();
  const error = (await props.searchParams).error;
  const found = getOrder(Number((await props.params).id));
  if (!found) notFound();
  const { order: o, items, credit } = found;
  const events = orderEvents(o.id);
  const actions = nextFor(o.status, "staff", "admin");
  const wa = `https://wa.me/${o.phone.startsWith("54") ? o.phone : `549${o.phone}`}`;

  return (
    <>
      <p className="small">
        <Link href={`/admin?fecha=${o.delivery_date}`}>← Pedidos del {dateLabel(o.delivery_date)}</Link>
      </p>
      <h1>
        {o.number} · {o.name}
      </h1>
      <p>
        <span className="pill" data-testid="detail-status">{STATUSES[o.status]}</span>{" "}
        <span className="muted">
          {o.delivery_window} · {o.address} ({o.zone}) ·{" "}
          <a href={wa} target="_blank" rel="noreferrer">
            {o.phone}
          </a>
        </span>
      </p>
      {error && (
        <p className="card small" role="alert" data-testid="transition-error" style={{ borderColor: "#b4453a" }}>
          No se pudo: {error.slice(0, 200)}
        </p>
      )}
      <div className="inline" style={{ flexWrap: "wrap", marginBottom: 16, gap: 8 }}>
        {actions.map((e) => (
          <form action={transitionAction} key={`${e.to}-${e.label}`} className="inline">
            <input type="hidden" name="id" value={o.id} />
            <input type="hidden" name="to" value={e.to} />
            {e.checks?.includes("monto") && (
              <>
                <input name="amount" required inputMode="numeric" placeholder="Monto recibido" aria-label="Monto recibido" style={{ width: 130 }} />
                <input name="reference" required minLength={4} placeholder="N.º de operación" aria-label="Número de operación" style={{ width: 150 }} />
              </>
            )}
            {e.checks?.includes("motivo") && (
              <input name="reason" required minLength={3} placeholder="Motivo" aria-label={`Motivo: ${e.label}`} style={{ width: 150 }} />
            )}
            <button className={`btn small ${e.to === "cancelado" || e.to === "fallido" ? "warn" : ""}`}>{e.label}</button>
          </form>
        ))}
        {actions.length === 0 && <span className="small muted">Sin acciones disponibles en este estado.</span>}
      </div>
      <div className="cols">
        <div className="card tw">
          <table>
            <thead>
              <tr>
                <th>Producto</th>
                <th>Pedido</th>
                <th>Real</th>
                <th className="r">Importe</th>
                <th className="r">Ajuste</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td>{i.name}</td>
                  <td>{qtyLabel(i.qty, i.unit)}</td>
                  <td>{i.real_kg !== null ? qtyLabel(i.real_kg, "kg") : "—"}</td>
                  <td className="r num">{money(i.amount)}</td>
                  <td className="r num">{i.adjustment ? money(i.adjustment) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card">
          <table>
            <tbody>
              <tr><td>Subtotal</td><td className="r num">{money(o.subtotal)}</td></tr>
              <tr><td>Envío</td><td className="r num">{money(o.shipping)}</td></tr>
              <tr><td>Saldo aplicado</td><td className="r num">{money(-o.credit_applied)}</td></tr>
              <tr className="total"><td>Total</td><td className="r num">{money(o.total)}</td></tr>
              <tr><td>Ajuste por peso</td><td className="r num">{money(o.adjustment)}</td></tr>
              <tr><td>Saldo actual del cliente</td><td className="r num" data-testid="customer-credit">{money(credit)}</td></tr>
            </tbody>
          </table>
          <p className="small muted">
            Pago: {PAYMENT_METHODS[o.payment_method]}. Saldo positivo: a favor del cliente; negativo: nos debe y se suma
            en el próximo pedido.
          </p>
          <p className="small">Si falta algo: {SUBSTITUTIONS[o.substitution]}.</p>
          {o.notes && <p className="small">Nota: {o.notes}</p>}
          <p className="small muted">
            Aceptó términos: {o.terms_version ?? "— (pedido anterior a los términos)"}
          </p>
          <form action={invoiceAction} className="inline" style={{ marginBottom: 12 }}>
            <input type="hidden" name="id" value={o.id} />
            <label className="small">
              Factura (ARCA, a mano)
              <input name="invoice" defaultValue={o.invoice_number ?? ""} placeholder="0002-00000015" style={{ width: 150 }} />
            </label>
            <button className="btn small ghost">Guardar</button>
          </form>
          {orderPayments(o.id).map((p) => (
            <p key={p.provider_payment_id} className="small" data-testid="payment">
              Pago {money(p.amount)} · {p.provider_payment_id} · {p.actor_id}
            </p>
          ))}
          {orderCharges(o.id).map((c) => (
            <div key={c.id} className="card small" data-testid={`charge-v${c.version}`}>
              Reajuste v{c.version}: {money(c.amount)} · <b>{c.status}</b>
              {c.status === "abierto" && (
                <form action={payChargeAction} className="inline" style={{ marginTop: 6, flexWrap: "wrap" }}>
                  <input type="hidden" name="id" value={o.id} />
                  <input type="hidden" name="charge" value={c.id} />
                  <input name="amount" required inputMode="numeric" placeholder="Monto" aria-label="Monto del reajuste" style={{ width: 100 }} />
                  <input name="reference" required minLength={4} placeholder="N.º de operación" aria-label="Operación del reajuste" style={{ width: 140 }} />
                  <button className="btn small">Registrar pago del reajuste</button>
                </form>
              )}
            </div>
          ))}
          {["armado", "en_reparto", "entregado"].includes(o.status) && !orderCharges(o.id).some((c) => c.status === "abierto") && (
            <form action={reissueChargeAction}>
              <input type="hidden" name="id" value={o.id} />
              <button className="btn small ghost">Revisar reajuste</button>
            </form>
          )}
          {pendingNotices()
            .filter((n) => n.order_id === o.id)
            .map((n) => (
              <form action={noticeAction} key={n.id} className="card small stack" data-testid="notice">
                <input type="hidden" name="id" value={n.id} />
                <input type="hidden" name="back" value={`/admin/pedidos/${o.id}`} />
                <span>Aviso pendiente: {n.body}</span>
                <span className="inline">
                  <button className="btn small">Abrir en WhatsApp</button>
                  <button className="btn small ghost" name="do" value="descartar">Descartar</button>
                </span>
              </form>
            ))}
          {o.parent_id && (
            <p className="small" data-testid="parent-link">
              Agregado de <Link href={`/admin/pedidos/${o.parent_id}`}>pedido original</Link>: viaja y se entrega con él.
            </p>
          )}
          {childOrders(o.id).map((c) => (
            <p key={c.id} className="small" data-testid={`child-${c.number}`}>
              Agregado <Link href={`/admin/pedidos/${c.id}`}>{c.number}</Link> · {money(c.total)} · {STATUSES[c.status]}
            </p>
          ))}
          {canAddOn(o.id).ok && (
            <details className="card small" style={{ marginBottom: 12 }}>
              <summary>Sumar productos (pedido por WhatsApp)</summary>
              <form action={adminAddOnAction} className="stack" style={{ marginTop: 8 }}>
                <input type="hidden" name="id" value={o.id} />
                {[0, 1, 2, 3, 4].map((i) => (
                  <span key={i} className="inline">
                    <select name={`p${i}`} defaultValue="" aria-label={`Producto ${i + 1}`}>
                      <option value="">—</option>
                      {listProducts().map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <input name={`q${i}`} inputMode="decimal" placeholder="Cant." aria-label={`Cantidad ${i + 1}`} style={{ width: 70 }} />
                  </span>
                ))}
                <button className="btn small">Crear agregado</button>
              </form>
            </details>
          )}
          <h3 className="small" style={{ marginBottom: 4 }}>Historial</h3>
          <ol className="small" data-testid="history" style={{ paddingLeft: 18, marginTop: 0 }}>
            {events.map((ev) => (
              <li key={ev.id}>
                {ev.created_at.slice(5, 16)} · {ev.from_status ? `${STATUSES[ev.from_status] ?? ev.from_status} → ` : ""}
                {STATUSES[ev.to_status] ?? ev.to_status} · {ev.actor_kind}
                {ev.reason ? ` · ${ev.reason}` : ""}
              </li>
            ))}
          </ol>
          {o.customer_verified_at ? (
            <p className="small" data-testid="customer-verified">Número verificado por WhatsApp: usa su saldo.</p>
          ) : (
            <form action={verifyCustomerAction}>
              <input type="hidden" name="id" value={o.id} />
              <p className="small muted">
                Número sin verificar: el saldo no se usa en sus pedidos. Verificalo solo si el cliente te escribió desde
                este número por WhatsApp.
              </p>
              <button className="btn small ghost">Verificado por WhatsApp</button>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
