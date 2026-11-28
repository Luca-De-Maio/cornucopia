import DateNav, { pickDate } from "@/components/DateNav";
import { requireAdmin } from "@/lib/auth";
import { dateLabel, money } from "@/lib/format";
import { claimMetrics, closings, dayMetrics, suggestionMetrics, type Metric } from "@/lib/metrics";
import { saveClosingAction } from "../../actions";

const show = (m: Metric) => (m.value === null ? "sin datos" : m.unit === "$" ? money(m.value) : m.unit === "$/kg" ? `${money(m.value)}/kg` : `${m.value.toLocaleString("es-AR")} ${m.unit}`);

/** Cierre del día (FO §7.2): métricas con numerador y denominador; si falta el dato, «sin datos». */
export default async function ClosingPage(props: { searchParams: Promise<{ fecha?: string }> }) {
  await requireAdmin();
  const date = pickDate((await props.searchParams).fecha);
  const metrics = dayMetrics(date);
  const from = new Date(new Date(`${date}T12:00:00Z`).getTime() - 6 * 86_400_000).toISOString().slice(0, 10);
  const cm = claimMetrics(from, date);
  const sug = suggestionMetrics();
  const saved = closings(date);
  return (
    <>
      <h1>Cierre del {dateLabel(date)}</h1>
      <DateNav current={date} base="/admin/cierre" />
      <div className="card tw">
        <table>
          <thead>
            <tr><th>Métrica</th><th className="r">Valor</th><th className="r">Base</th><th>Meta</th></tr>
          </thead>
          <tbody>
            {metrics.map((m) => (
              <tr key={m.key} data-testid={`m-${m.key}`}>
                <td>{m.label}{m.note && <div className="small muted">{m.note}</div>}</td>
                <td className="r num"><b>{show(m)}</b></td>
                <td className="r small muted">{m.num ?? "—"} / {m.den ?? "—"}</td>
                <td className="small">{m.target ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2 style={{ fontSize: 18, marginTop: 24 }}>Reclamos (últimos 7 días)</h2>
      <p className="small" data-testid="claims-rate">
        Reclamos / pedidos: <b>{cm.claimsPerOrder.value ?? "sin datos"}{cm.claimsPerOrder.value !== null ? " %" : ""}</b> ({cm.claimsPerOrder.num}/{cm.claimsPerOrder.den}) ·
        Reintegrado / venta: <b>{cm.refundedPerSale.value ?? "sin datos"}{cm.refundedPerSale.value !== null ? " %" : ""}</b>
      </p>
      <p className="small">Por producto: {cm.byProduct.map((p) => `${p.name} ${p.n}${p.n >= 2 ? " ⚠" : ""}`).join(" · ") || "ninguno"}</p>
      <p className="small">Por armador: {cm.byPacker.map((p) => `${p.packer} ${p.n}`).join(" · ") || "ninguno"}</p>
      <h2 style={{ fontSize: 18, marginTop: 24 }}>Sugerencias</h2>
      <p className="small" data-testid="suggestions">
        {sug.map((x) => `${x.kind}: ${x.unchangedPct} % aceptado igual, corrección media ${x.meanCorrectionPct} % (${x.n})${x.review ? " — revisar supuestos" : ""}`).join(" · ") || "Todavía no hay sugerencias aceptadas."}
      </p>
      <form action={saveClosingAction} className="card stack" style={{ marginTop: 16 }}>
        <input type="hidden" name="fecha" value={date} />
        <label>
          Observaciones del día (lo que no está en los números)
          <textarea name="notes" rows={3} maxLength={1000} />
        </label>
        <button className="btn">Guardar cierre{saved.length ? ` (versión ${saved[0].version + 1})` : ""}</button>
      </form>
      {saved.length > 0 && (
        <p className="small muted" data-testid="closings">
          Guardado: {saved.map((c) => `v${c.version} ${c.created_at}`).join(" · ")}
        </p>
      )}
    </>
  );
}
