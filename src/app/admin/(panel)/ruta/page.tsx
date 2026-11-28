import DateNav, { pickDate } from "@/components/DateNav";
import { requireRole } from "@/lib/auth";
import { STATUSES } from "@/lib/config";
import { listOrders } from "@/lib/data";
import { dateLabel, money } from "@/lib/format";
import { todayAR } from "@/lib/logic";
import { setRouteAction, transitionAction } from "../../actions";

const DRIVER_STATES = ["armado", "en_reparto", "entregado", "fallido"];

export default async function RoutePage(props: { searchParams: Promise<{ fecha?: string; error?: string }> }) {
  const { staff } = await requireRole("admin", "repartidor");
  const driver = staff.role === "repartidor";
  const sp = await props.searchParams;
  const date = pickDate(sp.fecha);
  // El repartidor ve solo lo que ya está armado o en la calle: nada de pedidos sin pagar ni datos de más.
  const all = listOrders(date, false).filter((o) => !driver || DRIVER_STATES.includes(o.status));
  // AGR-05: un agregado no es otra parada; va con su pedido original.
  const kids = new Map<number, typeof all>();
  for (const o of all) if (o.parent_id) kids.set(o.parent_id, [...(kids.get(o.parent_id) ?? []), o]);
  const orders = all.filter((o) => !o.parent_id || !all.some((p) => p.id === o.parent_id));
  const windows = [...new Set(orders.map((o) => o.delivery_window))].sort();

  return (
    <>
      <h1>Hoja de ruta del {dateLabel(date)}</h1>
      <p className="muted noprint">
        Poné el número de parada y guardá. La lista se ordena por parada; los que no tienen número van al final, por
        zona. El link de mapa abre la dirección en Google Maps.
      </p>
      <DateNav current={date} base="/admin/ruta" />
      {sp.error && (
        <p className="card small" role="alert" data-testid="transition-error">
          No se pudo: {sp.error.slice(0, 200)}
        </p>
      )}
      {windows.map((w) => (
        <section key={w} className="card sheet" style={{ marginBottom: 16 }}>
          <h2 style={{ fontSize: 18 }}>Ventana {w}</h2>
          <div className="tw">
            <table>
              <thead>
                <tr>
                  <th>Parada</th>
                  <th>Pedido</th>
                  <th>Dirección</th>
                  <th className="r">Cobrar</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {orders
                  .filter((o) => o.delivery_window === w)
                  .map((o) => (
                    <tr key={o.id}>
                      <td>
                        {driver ? (
                          <b>{o.route_order ?? "—"}</b>
                        ) : (
                          <form action={setRouteAction} className="inline">
                            <input type="hidden" name="id" value={o.id} />
                            <input name="route" defaultValue={o.route_order ?? ""} inputMode="numeric" style={{ width: 56 }} aria-label={`Parada de ${o.number}`} />
                            <button className="btn small ghost noprint">OK</button>
                          </form>
                        )}
                      </td>
                      <td>
                        {o.number}
                        <div className="small">{o.name}</div>
                        {(!driver || (date === todayAR() && ["armado", "en_reparto"].includes(o.status))) && <div className="muted small">{o.phone}</div>}
                      </td>
                      <td>
                        {o.address}
                        <div className="muted small">
                          {o.zone} ·{" "}
                          <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${o.address}, ${o.zone}, CABA`)}`} target="_blank" rel="noreferrer">
                            mapa
                          </a>
                        </div>
                        {o.notes && <div className="small">Nota: {o.notes}</div>}
                      </td>
                      <td className="r num">
                        {o.status === "creado" ? money(o.total) : "Pagado"}
                        {(kids.get(o.id) ?? []).map((k) => (
                          <div key={k.id} className="small" data-testid={`route-addon-${k.number}`}>
                            + {k.number.split("-").pop()}: {k.status === "creado" ? money(k.total) : "pagado"}
                          </div>
                        ))}
                      </td>
                      <td>
                        <span className="small">{STATUSES[o.status]}</span>
                        <div className="inline noprint" style={{ marginTop: 4, flexWrap: "wrap" }}>
                          {!driver && o.status === "armado" && (
                            <form action={transitionAction}>
                              <input type="hidden" name="id" value={o.id} />
                              <input type="hidden" name="to" value="en_reparto" />
                              <input type="hidden" name="back" value="/admin/ruta" />
                              <button className="btn small ghost">Cargado</button>
                            </form>
                          )}
                          {o.status === "en_reparto" && (
                            <>
                              {!driver && <form action={transitionAction}>
                                <input type="hidden" name="id" value={o.id} />
                                <input type="hidden" name="to" value="entregado" />
                                <input type="hidden" name="back" value="/admin/ruta" />
                                <button className="btn small">Entregado</button>
                              </form>}
                              <form action={transitionAction} className="inline">
                                <input type="hidden" name="id" value={o.id} />
                                <input type="hidden" name="to" value="fallido" />
                                <input type="hidden" name="back" value="/admin/ruta" />
                                <input name="reason" required minLength={3} placeholder="Motivo" aria-label={`Motivo de la falla de ${o.number}`} style={{ width: 110 }} />
                                <button className="btn small warn">Falló</button>
                              </form>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      {orders.length === 0 && <p className="muted">No hay pedidos.</p>}
    </>
  );
}
