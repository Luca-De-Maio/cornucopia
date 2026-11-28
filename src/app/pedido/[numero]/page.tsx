import { notFound } from "next/navigation";
import AutoRefresh from "@/components/AutoRefresh";
import { CLAIM_WINDOW_HOURS } from "@/lib/claims";
import { claimAction } from "./actions";
import ClearCart from "@/components/ClearCart";
import SiteHeader from "@/components/SiteHeader";
import { PAYMENT_METHODS, STATUSES, SUBSTITUTIONS, WHATSAPP } from "@/lib/config";
import { canAddOn, childOrders, getOrderPublic } from "@/lib/data";
import Link from "next/link";
import { LEGAL, show } from "@/lib/legal";
import { orderEvents } from "@/lib/orders";
import { orderCharges } from "@/lib/reajuste";
import { dateLabel, money, qtyLabel } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function PedidoPage(props: {
  params: Promise<{ numero: string }>;
  searchParams: Promise<{ t?: string; nuevo?: string; reclamo?: string; estado?: string; monto?: string; reclamo_error?: string }>;
}) {
  const { numero } = await props.params;
  const sp = await props.searchParams;
  const { t, nuevo } = sp;
  const found = t ? getOrderPublic(numero, t) : null;
  if (!found) notFound();
  const { order: o, items } = found;
  // Línea de tiempo pública: solo estados y horas, sin quién lo hizo ni motivos internos.
  const timeline = orderEvents(o.id).map((e) => ({ status: e.to_status, at: e.created_at }));
  const live = !["entregado", "cancelado"].includes(o.status);
  // DEV-03: el formulario de reclamo aparece solo dentro de las 24 h de la entrega (el servidor vuelve a validar).
  const deliveredMs = o.delivered_at ? new Date(`${o.delivered_at.replace(" ", "T")}Z`).getTime() : null;
  const canClaim = o.status === "entregado" && deliveredMs !== null && Date.now() - deliveredMs <= CLAIM_WINDOW_HOURS * 3_600_000;
  const hhmm = (at: string) =>
    new Date(`${at.replace(" ", "T")}${at.includes("Z") || at.includes("+") ? "" : "Z"}`).toLocaleString("es-AR", {
      timeZone: "America/Argentina/Buenos_Aires", weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
    });
  const wa = WHATSAPP
    ? `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(`Hola! Hice el pedido ${o.number} para el ${dateLabel(o.delivery_date)}.`)}`
    : null;

  return (
    <>
      <SiteHeader ticker={false} />
      {nuevo && <ClearCart />}
      {live && <AutoRefresh />}
      <main className="wrap" style={{ paddingTop: 24, paddingBottom: 48 }}>
        {nuevo && <p className="ok">¡Listo! Recibimos tu pedido.</p>}
        <h1 data-testid="order-number">Pedido {o.number}</h1>
        <p>
          <span className="pill">{STATUSES[o.status]}</span>{" "}
          <span className="muted">
            Entrega el {dateLabel(o.delivery_date)}, de {o.delivery_window}, en {o.address} ({o.zone}).
          </span>
        </p>
        <div className="cols">
          <div className="card tw">
            <table>
              <thead>
                <tr>
                  <th>Producto</th>
                  <th>Cantidad</th>
                  <th className="r">Importe</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id}>
                    <td>{i.name}</td>
                    <td>
                      {qtyLabel(i.qty, i.unit)}
                      {i.real_kg !== null && <div className="muted small">Pesó {qtyLabel(i.real_kg, "kg")}</div>}
                    </td>
                    <td className="r num">{money(i.amount)}</td>
                  </tr>
                ))}
                <tr>
                  <td colSpan={2}>Envío</td>
                  <td className="r num">{o.shipping ? money(o.shipping) : "Gratis"}</td>
                </tr>
                {o.credit_applied !== 0 && (
                  <tr>
                    <td colSpan={2}>{o.credit_applied > 0 ? "Saldo a favor usado" : "Saldo pendiente anterior"}</td>
                    <td className="r num">{money(-o.credit_applied)}</td>
                  </tr>
                )}
                <tr className="total">
                  <td colSpan={2}>Total</td>
                  <td className="r num">{money(o.total)}</td>
                </tr>
                {o.adjustment !== 0 && (
                  <tr>
                    <td colSpan={2}>Ajuste por peso (va a tu saldo)</td>
                    <td className="r num">{money(o.adjustment)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="card">
            {o.parent_id && (
              <p className="small" data-testid="addon-of">
                Es un agregado: viaja con tu pedido original, en la misma entrega.
              </p>
            )}
            {childOrders(o.id).filter((c) => c.status !== "cancelado").length > 0 && (
              <p className="small" data-testid="addons">
                Agregados: {childOrders(o.id).filter((c) => c.status !== "cancelado").map((c) => `${c.number} (${STATUSES[c.status]})`).join(", ")}
              </p>
            )}
            {canAddOn(o.id).ok && (
              <Link className="btn line" href={`/pedido/${o.number}/agregar?t=${t}`} data-testid="addon-link">
                Sumar productos
              </Link>
            )}
            <h2 style={{ fontSize: 18 }}>Seguimiento</h2>
            <ol className="small timeline" data-testid="timeline">
              {timeline.map((e, i) => (
                <li key={i}>
                  <b>{STATUSES[e.status]}</b> · {hhmm(e.at)}
                </li>
              ))}
            </ol>
            {orderCharges(o.id)
              .filter((c) => c.status === "abierto")
              .map((c) => (
                <p key={c.id} className="card small" data-testid="reajuste">
                  Al pesar, tu pedido salió {money(c.amount)} más (con el tope del 10 %). Podés transferirlo con los datos
                  que te mandamos por WhatsApp o sumarlo al próximo pedido.
                </p>
              ))}
            <h2 style={{ fontSize: 18 }}>Pago</h2>
            <p className="small" data-testid="final-price">
              Total a pagar: <strong>{money(o.total)}</strong>. Cobra: {show(LEGAL.titular)}.
            </p>
            <p className="small">
              Elegiste <strong>{PAYMENT_METHODS[o.payment_method]}</strong>. Te mandamos el link o los datos por WhatsApp
              para pagar antes de la compra en el Mercado.
            </p>
            {o.status === "creado" && o.expires_at && (
              <p className="small" data-testid="expires">
                Si no está pago a las{" "}
                {new Date(o.expires_at).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", weekday: "long", hour: "2-digit", minute: "2-digit" })}{" "}
                h, el pedido se cancela solo.
              </p>
            )}
            <p className="small" data-testid="substitution">
              Si falta algo: <strong>{SUBSTITUTIONS[o.substitution]}</strong>.
            </p>
            {wa && (
              <a className="btn" href={wa} target="_blank" rel="noreferrer">
                Escribinos por WhatsApp
              </a>
            )}
            {sp.reclamo && (
              <p className="card small" data-testid="claim-done">
                Recibimos tu reclamo {sp.reclamo.slice(0, 20)}.{" "}
                {sp.estado === "aprobado" ? `Te acreditamos ${money(Number(sp.monto) || 0)} de saldo para tu próximo pedido.` : "Lo revisamos y te escribimos por WhatsApp."}
              </p>
            )}
            {sp.reclamo_error && (
              <p className="card small error" role="alert" data-testid="claim-error">
                {sp.reclamo_error.slice(0, 200)}
              </p>
            )}
            {canClaim && t && (
              <details className="card" data-testid="claim-form">
                <summary>¿Algo no estuvo bien? Reclamá acá</summary>
                <form action={claimAction} className="stack">
                  <input type="hidden" name="number" value={o.number} />
                  <input type="hidden" name="t" value={t} />
                  <label>
                    Producto
                    <select name="item" required defaultValue="">
                      <option value="" disabled>Elegí</option>
                      {items.map((i) => (
                        <option key={i.id} value={i.id}>{i.name}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Qué pasó
                    <select name="kind" required defaultValue="calidad">
                      <option value="calidad">No estaba bueno</option>
                      <option value="faltante">No llegó</option>
                      <option value="equivocado">Llegó otro producto</option>
                    </select>
                  </label>
                  <label>
                    Cantidad (kg o unidades)
                    <input name="qty" required inputMode="decimal" />
                  </label>
                  <label>
                    Contanos
                    <textarea name="reason" required minLength={5} maxLength={500} rows={3} />
                  </label>
                  <button className="btn">Enviar reclamo</button>
                </form>
              </details>
            )}
            <p className="muted small">
              Guardá este link para ver el estado del pedido. Garantía de calidad: si un producto no cumple, mandanos una foto dentro de las 24 h y te devolvemos el 100 % de lo que pagaste por él.
            </p>
          </div>
        </div>
      </main>
    </>
  );
}
