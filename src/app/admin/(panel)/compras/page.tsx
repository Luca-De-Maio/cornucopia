import DateNav, { pickDate } from "@/components/DateNav";
import { requireAdmin } from "@/lib/auth";
import { dateLabel, money, qtyLabel } from "@/lib/format";
import { todayAR } from "@/lib/logic";
import { flaggedProducts } from "@/lib/metrics";
import { dayPurchases, shortages } from "@/lib/purchases";
import { acceptPurchaseAction, receivePurchaseAction } from "../../actions";

/** Compra del día (FO §4.1): sugerido en bultos → aceptado → recibido, con costo y descarte. */
export default async function PurchasePage(props: { searchParams: Promise<{ fecha?: string; error?: string }> }) {
  await requireAdmin();
  const sp = await props.searchParams;
  const date = pickDate(sp.fecha);
  const rows = dayPurchases(date);
  const suppliers = [...new Set(rows.map((r) => r.supplier))];
  const missing = shortages(date);
  const cost = rows.reduce((s, r) => s + (r.cost_total ?? 0), 0);
  // DEV-09: un producto con 2+ reclamos en la semana se marca para mirarlo bien al comprar.
  const flagged = flaggedProducts(todayAR());

  return (
    <>
      <h1>Lista de compra para el {dateLabel(date)}</h1>
      <p className="muted">
        Suma de los pedidos confirmados, redondeada a bultos. Corregí los bultos y aceptá; al volver del mercado cargá lo
        que se recibió, cuánto costó y lo que se descartó. Lo que no alcanza se resuelve en el armado como faltante.
      </p>
      <DateNav current={date} base="/admin/compras" />
      {sp.error && (
        <p className="card small" role="alert" data-testid="purchase-error">
          No se pudo: {sp.error.slice(0, 200)}
        </p>
      )}
      {rows.length === 0 && <p className="muted">Todavía no hay pedidos confirmados para esta fecha.</p>}
      {missing.length > 0 && (
        <p className="card small" data-testid="shortages">
          Faltantes para el armado: {missing.map((m) => `${m.name} ${qtyLabel(m.missing, m.unit as "kg")}`).join(", ")}.
        </p>
      )}
      {cost > 0 && (
        <p className="small" data-testid="purchase-cost">
          Costo cargado: <b className="num">{money(cost)}</b>
        </p>
      )}
      {suppliers.map((s) => {
        const mine = rows.filter((r) => r.supplier === s);
        const msg =
          `Hola! Para el ${dateLabel(date)} te pido:\n` +
          mine.map((r) => `- ${r.accepted_bultos ?? r.suggested_bultos} × ${r.name} (${r.bulto_label})`).join("\n") +
          "\nGracias!";
        return (
          <section key={s} className="card sheet" style={{ marginBottom: 16 }}>
            <h2 style={{ fontSize: 18 }}>{s}</h2>
            <form action={acceptPurchaseAction} id={`accept-${s}`}>
              <input type="hidden" name="fecha" value={date} />
            </form>
            <div className="tw">
              <table>
                <thead>
                  <tr>
                    <th>Producto</th>
                    <th className="r">Pedido</th>
                    <th className="r">Sugerido</th>
                    <th className="r">Bultos</th>
                    <th>Recibido</th>
                  </tr>
                </thead>
                <tbody>
                  {mine.map((r) => (
                    <tr key={r.product_id} data-testid={`buy-${r.name}`}>
                      <td>
                        {r.name}
                        {flagged.has(r.product_id) && <div className="small" data-testid="flag">⚠ 2+ reclamos esta semana: revisar al comprar</div>}
                      </td>
                      <td className="r num">{qtyLabel(r.ordered_qty, r.unit as "kg")}</td>
                      <td className="r num">
                        <strong data-testid="bultos">{r.suggested_bultos}</strong>
                        <div className="small muted">{r.bulto_label}</div>
                      </td>
                      <td className="r">
                        <input
                          form={`accept-${s}`}
                          name={`b_${r.product_id}`}
                          defaultValue={r.accepted_bultos ?? r.suggested_bultos}
                          inputMode="numeric"
                          disabled={r.received_qty !== null}
                          aria-label={`Bultos de ${r.name}`}
                          style={{ width: 56 }}
                        />
                        {r.accepted_bultos !== null && <div className="small muted" data-testid="accepted">aceptado</div>}
                      </td>
                      <td>
                        {r.accepted_bultos === null ? (
                          <span className="small muted">Aceptá primero</span>
                        ) : r.received_qty !== null ? (
                          <span className="small" data-testid="received">
                            {qtyLabel(r.received_qty, r.unit as "kg")} · {money(r.cost_total ?? 0)}
                            {r.discard_qty ? ` · descarte ${qtyLabel(r.discard_qty, r.unit as "kg")}` : ""} ·{" "}
                            {r.balance! < 0 ? <b>falta {qtyLabel(-r.balance!, r.unit as "kg")}</b> : `sobra ${qtyLabel(r.balance!, r.unit as "kg")}`}
                          </span>
                        ) : (
                          <form action={receivePurchaseAction} className="inline" style={{ flexWrap: "wrap" }}>
                            <input type="hidden" name="fecha" value={date} />
                            <input type="hidden" name="product" value={r.product_id} />
                            <input name="received" required inputMode="decimal" placeholder="cant." aria-label={`Recibido de ${r.name}`} style={{ width: 64 }} />
                            <input name="cost" required inputMode="numeric" placeholder="$ total" aria-label={`Costo de ${r.name}`} style={{ width: 80 }} />
                            <input name="discard" inputMode="decimal" placeholder="descarte" aria-label={`Descarte de ${r.name}`} style={{ width: 70 }} />
                            <button className="btn small ghost">OK</button>
                          </form>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button form={`accept-${s}`} className="btn small noprint" style={{ marginTop: 8 }}>
              Aceptar compra de {s}
            </button>
            <label className="noprint" style={{ marginTop: 12 }}>
              Mensaje para el puestero (copiar y mandar por WhatsApp)
              <textarea readOnly rows={Math.min(12, mine.length + 3)} defaultValue={msg} />
            </label>
          </section>
        );
      })}
    </>
  );
}
