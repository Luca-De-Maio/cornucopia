import { notFound } from "next/navigation";
import { currentStaff } from "@/lib/auth";
import { bagByCode, bagsOf, bagSuggestion, showCode } from "@/lib/bags";
import { CONTAINERS } from "@/lib/config";
import { listProducts } from "@/lib/data";
import { db } from "@/lib/db";
import { qtyLabel } from "@/lib/format";
import { PHOTOS_ENABLED, stationItems } from "@/lib/packing";
import { bagAction } from "./actions";
import "../../admin/admin.css";

export const dynamic = "force-dynamic";

/**
 * Bolsa y estación de armado (FO §2, §4.2). Sin sesión de staff responde 404, exista o no el código.
 * Muestra parada·bolsa, zona, ventana y contenido; ni precio ni teléfono (ARM-04).
 */
export default async function BagPage(props: { params: Promise<{ codigo: string }>; searchParams: Promise<{ error?: string }> }) {
  const staff = await currentStaff();
  if (!staff) notFound();
  const bag = bagByCode((await props.params).codigo);
  if (!bag) notFound();
  const all = bagsOf(bag.order_id);
  const items = stationItems(bag.id);
  const sug = bagSuggestion(bag.order_id);
  const meta = db().prepare("SELECT status, started_at, started_by, needs_review, reviewed_by FROM bags WHERE id = ?").get(bag.id) as {
    status: string; started_at: string | null; started_by: string | null; needs_review: number; reviewed_by: string | null;
  };
  const subst = (db().prepare("SELECT substitution FROM orders WHERE id = ?").get(bag.order_id) as { substitution: string }).substitution;
  const packer = staff.role !== "repartidor";
  const packing = packer && bag.status_order === "en_armado" && meta.status === "abierta";
  const canStart = packer && ["confirmado", "en_armado"].includes(bag.status_order) && meta.status === "abierta" && !meta.started_at;
  const pending = items.filter((i) => i.state === "pendiente").length;
  const error = (await props.searchParams).error;
  const hidden = (
    <>
      <input type="hidden" name="code" value={bag.code} />
    </>
  );
  return (
    <main className="wrap admin station" style={{ paddingTop: 24, maxWidth: 640 }}>
      <p className="muted small">
        {bag.number} · {bag.zone} · {bag.delivery_window}
      </p>
      <h1 data-testid="bag-title">
        {bag.route_order ? `${bag.route_order}·${bag.letter}` : `Bolsa ${bag.letter}`} <span className="small muted">({CONTAINERS[bag.kind].label})</span>
      </h1>
      <p className="small">
        Código <b className="num">{showCode(bag.code)}</b> · bolsa {all.findIndex((b) => b.id === bag.id) + 1} de {all.length} ·{" "}
        <span data-testid="bag-status">{meta.status === "cerrada" ? "cerrada" : meta.started_at ? "armando" : "sin empezar"}</span>
      </p>
      {error && (
        <p className="error" role="alert" data-testid="station-error">
          {error.slice(0, 200)}
        </p>
      )}
      {canStart && (
        <form action={bagAction}>
          {hidden}
          <button className="btn big" name="do" value="empezar">
            Empezar a armar
          </button>
        </form>
      )}
      <ul className="station-items" data-testid="bag-items">
        {items.map((i) => (
          <li key={i.item_id} className={`card st-${i.state}`} data-testid={`st-item-${i.item_id}`}>
            <div className="inline" style={{ justifyContent: "space-between" }}>
              <b>{i.name}</b>
              <span className="num">{qtyLabel(i.qty, i.unit)}</span>
            </div>
            {i.state !== "pendiente" && (
              <p className="small" data-testid={`st-state-${i.item_id}`}>
                {i.state === "listo" ? (i.real_kg !== null ? `Pesó ${qtyLabel(i.real_kg, "kg")}` : "Listo ✓") : i.state === "falta" ? "Faltó: se reintegra" : `Reemplazado ${i.note}`}
              </p>
            )}
            {packing && i.state === "pendiente" && (
              <div className="stack">
                <form action={bagAction} className="inline">
                  {hidden}
                  <input type="hidden" name="do" value="item" />
                  <input type="hidden" name="item" value={i.item_id} />
                  {i.unit === "kg" ? (
                    <>
                      <input type="hidden" name="kind" value="peso" />
                      <input name="kg" required inputMode="decimal" placeholder="kg" aria-label={`Peso de ${i.name}`} className="big-input" />
                      <button className="btn big">Guardar</button>
                    </>
                  ) : (
                    <>
                      <input type="hidden" name="kind" value="ok" />
                      <button className="btn big" aria-label={`Listo ${i.name}`}>
                        ✓ Listo
                      </button>
                    </>
                  )}
                </form>
                <form action={bagAction} className="inline">
                  {hidden}
                  <input type="hidden" name="do" value="item" />
                  <input type="hidden" name="item" value={i.item_id} />
                  {subst === "reemplazar" ? (
                    <>
                      <input type="hidden" name="kind" value="reemplazar" />
                      <select name="product" required aria-label={`Reemplazo de ${i.name}`} defaultValue="">
                        <option value="" disabled>
                          Reemplazar por…
                        </option>
                        {listProducts().map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <button className="btn ghost">Falta: reemplazar</button>
                    </>
                  ) : (
                    <>
                      <input type="hidden" name="kind" value="reintegrar" />
                      <button className="btn ghost" aria-label={`Falta ${i.name}`}>
                        Falta: reintegrar
                      </button>
                    </>
                  )}
                </form>
              </div>
            )}
          </li>
        ))}
      </ul>
      {items.length === 0 && <p className="muted small">Bolsa vacía.</p>}
      {packing && meta.needs_review === 1 && !meta.reviewed_by && (
        <div className="card small" data-testid="needs-review">
          Esta bolsa está en el control de calidad: la revisa otra persona antes de cerrar.
          {meta.started_by !== `staff:${staff.id}` && (
            <form action={bagAction}>
              {hidden}
              <button className="btn big" name="do" value="control">
                Controlé esta bolsa
              </button>
            </form>
          )}
        </div>
      )}
      {packing && (
        <form action={bagAction}>
          {hidden}
          {!PHOTOS_ENABLED() && <p className="small muted">La foto de la bolsa llega con el almacenamiento privado (P11).</p>}
          <button className="btn big" name="do" value="cerrar" disabled={pending > 0}>
            Cerrar bolsa{pending > 0 ? ` (faltan ${pending})` : ""}
          </button>
        </form>
      )}
      {sug && (
        <p className="small muted" data-testid="bag-suggestion">
          Sugerido: {JSON.parse(sug.suggested_json).ambiente} caja(s) y {JSON.parse(sug.suggested_json).frio} de frío.
          {sug.accepted_json ? " Aceptado." : ""}
        </p>
      )}
      {packer && ["confirmado", "en_armado"].includes(bag.status_order) && meta.status === "abierta" && (
        <div className="inline" style={{ flexWrap: "wrap", gap: 8 }}>
          {!sug?.accepted_json && (
            <form action={bagAction}>
              {hidden}
              <button className="btn small" name="do" value="aceptar">
                Aceptar bolsas
              </button>
            </form>
          )}
          <form action={bagAction}>
            {hidden}
            <input type="hidden" name="kind" value={bag.kind} />
            <button className="btn small ghost" name="do" value="sumar">
              Abrir otra bolsa
            </button>
          </form>
          <form action={bagAction}>
            {hidden}
            <button className="btn small ghost" name="do" value="quitar">
              Quitar esta bolsa
            </button>
          </form>
        </div>
      )}
    </main>
  );
}
