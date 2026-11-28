import crypto from "node:crypto";
import { notFound } from "next/navigation";
import SiteHeader from "@/components/SiteHeader";
import { canAddOn, getOrderPublic, listProducts } from "@/lib/data";
import { dateLabel, money } from "@/lib/format";
import { addOnAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function AddOnPage(props: { params: Promise<{ numero: string }>; searchParams: Promise<{ t?: string; error?: string }> }) {
  const { numero } = await props.params;
  const { t, error } = await props.searchParams;
  const found = t ? getOrderPublic(numero, t) : null;
  if (!found) notFound();
  const o = found.order;
  const check = canAddOn(o.id);
  const products = listProducts();
  return (
    <>
      <SiteHeader ticker={false} />
      <main className="wrap" style={{ paddingTop: 24, paddingBottom: 48, maxWidth: 760 }}>
        <h1>Sumar productos al pedido {o.number}</h1>
        <p className="muted">
          Llegan en la misma entrega del {dateLabel(o.delivery_date)}, de {o.delivery_window}, a {o.address}. Sin costo de envío
          y sin mínimo; se paga aparte.
        </p>
        {error && (
          <p className="error" role="alert">
            {error.slice(0, 200)}
          </p>
        )}
        {!check.ok ? (
          <p className="card" data-testid="addon-closed">
            {check.error}
          </p>
        ) : (
          <form action={addOnAction} className="card stack">
            <input type="hidden" name="number" value={o.number} />
            <input type="hidden" name="t" value={t} />
            <input type="hidden" name="checkout_key" value={crypto.randomUUID()} />
            <div className="tw">
              <table>
                <tbody>
                  {products.map((p) => (
                    <tr key={p.id}>
                      <td>{p.name}</td>
                      <td className="r num">
                        {money(p.price)} / {p.unit}
                      </td>
                      <td>
                        <input name={`q_${p.id}`} inputMode="decimal" aria-label={`Cantidad de ${p.name}`} placeholder="0" style={{ width: 70 }} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button className="btn" data-testid="addon-submit">
              Sumar al pedido
            </button>
          </form>
        )}
      </main>
    </>
  );
}
