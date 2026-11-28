import { requireRole } from "@/lib/auth";
import { STATUSES } from "@/lib/config";
import { driverStops } from "@/lib/delivery";
import { dateLabel } from "@/lib/format";
import { todayAR } from "@/lib/logic";
import { waPhone } from "@/lib/notifier";
import { PHOTOS_ENABLED } from "@/lib/packing";
import { failAction, scanAction } from "./actions";

export const dynamic = "force-dynamic";

/** Celular del repartidor (RUT-10): paradas de hoy, carga y entrega por código de bolsa. */
export default async function DeliveryPage(props: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireRole("admin", "repartidor");
  const sp = await props.searchParams;
  const today = todayAR();
  const stops = driverStops(today, today);
  const toLoad = stops.filter((s) => s.status === "armado");
  return (
    <div className="station">
      <h1>Reparto de hoy · {dateLabel(today)}</h1>
      {sp.ok && <p className="card small" data-testid="scan-ok">{sp.ok.slice(0, 200)}</p>}
      {sp.error && <p className="card small error" role="alert" data-testid="scan-error">{sp.error.slice(0, 200)}</p>}
      <form action={scanAction} className="card stack">
        <label>
          Código de la bolsa (escaneá el QR o tipealo)
          <input name="code" required autoComplete="off" autoCapitalize="characters" placeholder="XXXX-XX" className="big-input" style={{ width: "100%" }} />
        </label>
        <label className="inline small">
          <input type="checkbox" name="manual" value="1" /> Lo tipeé (no lo escaneé)
        </label>
        <div className="inline" style={{ gap: 8 }}>
          <button className="btn big" name="do" value="cargar">Cargar en el auto</button>
          <button className="btn big ghost" name="do" value="entregar">Entregar</button>
        </div>
        {!PHOTOS_ENABLED() && <p className="small muted">La foto en la puerta llega con el almacenamiento privado (P11).</p>}
      </form>
      {toLoad.length > 0 && (
        <p className="small" data-testid="to-load">
          Falta cargar: {toLoad.map((s) => `${s.route_order ?? s.number} (${s.loaded}/${s.bags})`).join(" · ")}
        </p>
      )}
      <ol className="station-items">
        {stops.map((s) => (
          <li key={s.id} className="card" data-testid={`stop-${s.number}`}>
            <div className="inline" style={{ justifyContent: "space-between" }}>
              <b>{s.route_order ? `Parada ${s.route_order}` : s.number}</b>
              <span className="small">{STATUSES[s.status as keyof typeof STATUSES]}</span>
            </div>
            <div>{s.address}</div>
            <div className="small muted">
              {s.zone} · {s.window} · {s.bags} bolsa(s){s.status === "armado" ? `, cargadas ${s.loaded}` : ""}
            </div>
            {s.notes && <div className="small">Nota: {s.notes}</div>}
            <div className="inline" style={{ gap: 8, flexWrap: "wrap", marginTop: 6 }}>
              <a className="btn small ghost" href={s.nav} target="_blank" rel="noreferrer">Navegar</a>
              {s.phone && (
                <>
                  <a className="btn small ghost" href={`tel:${s.phone.replace(/\s/g, "")}`} data-testid={`call-${s.number}`}>Llamar</a>
                  <a className="btn small ghost" href={`https://wa.me/${waPhone(s.phone)}`} target="_blank" rel="noreferrer">WhatsApp</a>
                </>
              )}
            </div>
            {s.status === "en_reparto" && (
              <form action={failAction} className="inline" style={{ marginTop: 6 }}>
                <input type="hidden" name="id" value={s.id} />
                <input name="reason" required minLength={3} placeholder="Motivo" aria-label={`Motivo de la falla de ${s.number}`} />
                <button className="btn small warn">Falló</button>
              </form>
            )}
          </li>
        ))}
      </ol>
      {stops.length === 0 && <p className="muted">No hay pedidos armados para hoy.</p>}
    </div>
  );
}
