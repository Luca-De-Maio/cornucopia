import Link from "next/link";
import DateNav, { pickDate } from "@/components/DateNav";
import { requireAdmin } from "@/lib/auth";
import { PAYMENT_METHODS, STATUSES } from "@/lib/config";
import { expireOrders, listOrders } from "@/lib/data";
import { dateLabel, money } from "@/lib/format";
import { closeDayAction } from "../actions";

export default async function OrdersPage(props: { searchParams: Promise<{ fecha?: string }> }) {
  await requireAdmin();
  // El cron corre una vez por día; al abrir Pedidos se vencen también los impagos de más de 2 h.
  expireOrders();
  const date = pickDate((await props.searchParams).fecha);
  const orders = listOrders(date);
  // Un agregado no es otro pedido para las métricas (se cuenta la familia una vez).
  const live = orders.filter((o) => o.status !== "cancelado" && !o.parent_id);
  // La plata sí suma los agregados (se pagan aparte).
  const sum = (f: (o: (typeof orders)[number]) => number) => orders.filter((o) => o.status !== "cancelado").reduce((s, o) => s + f(o), 0);

  return (
    <>
      <h1>Pedidos del {dateLabel(date)}</h1>
      <DateNav current={date} base="/admin" />
      <div className="stats">
        <div className="stat"><b data-testid="stat-orders">{live.length}</b>pedidos</div>
        <div className="stat"><b>{money(sum((o) => o.total))}</b>a cobrar</div>
        <div className="stat"><b data-testid="stat-unpaid">{live.filter((o) => o.status === "creado").length}</b>sin pagar</div>
        <div className="stat"><b>{live.filter((o) => o.status === "entregado").length}</b>entregados</div>
      </div>
      {live.some((o) => o.status === "pagado" || o.status === "creado") && (
        <form action={closeDayAction} className="card noprint" style={{ marginBottom: 16 }}>
          <input type="hidden" name="fecha" value={date} />
          <p className="small" style={{ marginTop: 0 }}>
            <b>Cierre del día (manual).</b> Los pagados pasan a confirmados y entran a la compra; los que siguen sin pagar
            se cancelan. Hacelo después de las {"21"} h del día anterior al reparto.
          </p>
          <button className="btn small">Cerrar el día</button>
        </form>
      )}
      {orders.length === 0 ? (
        <p className="muted">No hay pedidos para esta fecha.</p>
      ) : (
        <div className="card tw">
          <table>
            <thead>
              <tr>
                <th>Pedido</th>
                <th>Cliente</th>
                <th>Zona y ventana</th>
                <th className="r">Total</th>
                <th>Pago</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} data-testid={`row-${o.number}`}>
                  <td>
                    <Link href={`/admin/pedidos/${o.id}`}>{o.number}</Link>
                  </td>
                  <td>
                    {o.name}
                    <div className="muted small">{o.phone}</div>
                  </td>
                  <td>
                    {o.zone}
                    <div className="muted small">{o.delivery_window}</div>
                  </td>
                  <td className="r num">{money(o.total)}</td>
                  <td className="small">{PAYMENT_METHODS[o.payment_method]}</td>
                  <td>
                    <span className="pill" data-testid={`status-${o.number}`}>{STATUSES[o.status]}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
