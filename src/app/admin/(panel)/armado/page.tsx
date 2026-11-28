import DateNav, { pickDate } from "@/components/DateNav";
import { requireRole } from "@/lib/auth";
import { bagsOf, showCode } from "@/lib/bags";
import Link from "next/link";
import { STATUSES } from "@/lib/config";
import { listOrders, orderItemsPicking, WEIGHABLE } from "@/lib/data";
import { dateLabel, money, qtyLabel } from "@/lib/format";
import { saveWeightsAction } from "../../actions";

export default async function PackingPage(props: { searchParams: Promise<{ fecha?: string }> }) {
  const { staff } = await requireRole("admin", "armador");
  // ARM-04: el armador ve número de pedido, ítems y cantidades. Sin nombre, notas ni plata.
  const packer = staff.role === "armador";
  const date = pickDate((await props.searchParams).fecha);
  const orders = listOrders(date, false);

  return (
    <>
      <h1>Armado del {dateLabel(date)}</h1>
      <p className="muted noprint">
        Una hoja por pedido. Cargá el peso real de lo que va por kilo: el ajuste pasa solo al saldo del cliente y el
        pedido queda como armado. Solo se arman pedidos pagados. Se imprime una hoja por página.
      </p>
      <DateNav current={date} base="/admin/armado" />
      {orders.length === 0 && <p className="muted">No hay pedidos para armar.</p>}
      {orders.map((o) => {
        const items = orderItemsPicking(o.id);
        const cold = items.some((i) => i.storage === "frio");
        return (
          <section key={o.id} className="card sheet" data-testid={`sheet-${o.number}`}>
            <h2 style={{ fontSize: 20 }}>
              <span>{packer ? o.number : `${o.number} · ${o.name}`}</span>
              <span className="small muted">
                {o.zone} · {o.delivery_window} · {STATUSES[o.status]} {cold && <span className="flag">FRÍO</span>}
              </span>
            </h2>
            {bagsOf(o.id).length > 0 && (
              <p className="small" data-testid={`bags-${o.number}`}>
                Bolsas:{" "}
                {bagsOf(o.id).map((b) => (
                  <Link key={b.id} href={`/b/${b.code}`} style={{ marginRight: 8 }}>
                    {b.letter} ({showCode(b.code)})
                  </Link>
                ))}
              </p>
            )}
            <p className="small" data-testid={`subst-${o.number}`}>
              Si falta algo: <b>{o.substitution === "reemplazar" ? "reemplazar por uno parecido" : "no reemplazar (se devuelve la plata)"}</b>
            </p>
            {!packer && o.notes && <p className="small">Nota: {o.notes}</p>}
            <form action={saveWeightsAction}>
              <input type="hidden" name="id" value={o.id} />
              <div className="tw">
                <table>
                  <thead>
                    <tr>
                      <th>✓</th>
                      <th>Producto</th>
                      <th>Pedido</th>
                      <th>Peso real (kg)</th>
                      {!packer && <th className="r">Ajuste</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((i) => (
                      <tr key={i.id}>
                        <td><span className="box" /></td>
                        <td>
                          {i.name}
                          {i.storage !== "ambiente" && <span className="muted small"> · {i.storage === "frio" ? "frío" : "frágil, arriba"}</span>}
                        </td>
                        <td>{qtyLabel(i.qty, i.unit)}</td>
                        <td>
                          {i.unit === "kg" ? (
                            <input
                              className="w"
                              name={`w_${i.id}`}
                              inputMode="decimal"
                              defaultValue={i.real_kg ?? ""}
                              aria-label={`Peso real de ${i.name}`}
                            />
                          ) : (
                            <span className="muted small">por unidad</span>
                          )}
                        </td>
                        {!packer && <td className="r num">{i.adjustment ? money(i.adjustment) : ""}</td>}
                      </tr>
                    ))}
                    {!packer && (
                      <tr className="total">
                        <td colSpan={4}>Ajuste del pedido (positivo: el cliente debe; negativo: a su favor)</td>
                        <td className="r num" data-testid={`adj-${o.number}`}>{money(o.adjustment)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <p className="small" style={{ marginBottom: 8 }}>
                <span className="box" />Sin golpes ni manchas <span className="box" />Lo blando arriba{" "}
                {cold && (
                  <>
                    <span className="box" />Hojas en bolsa aparte con frío{" "}
                  </>
                )}
                <span className="box" />Foto del pedido sacada
              </p>
              {o.status === "armado" && !packer ? (
                <button className="btn small noprint">Corregir pesos</button>
              ) : WEIGHABLE.includes(o.status) || o.status === "confirmado" ? (
                <p className="small muted noprint">Se arma bolsa por bolsa: tocá una bolsa de arriba (o escaneá su QR).</p>
              ) : ["creado", "pagado"].includes(o.status) ? (
                <p className="small muted noprint" data-testid={`unpaid-${o.number}`}>
                  {o.status === "creado" ? "Sin pago confirmado: no se arma." : "Pagado: se arma después del cierre del día."}
                </p>
              ) : null}
            </form>
          </section>
        );
      })}
    </>
  );
}
