import { headers } from "next/headers";
import QRCode from "qrcode";
import DateNav, { pickDate } from "@/components/DateNav";
import { requireAdmin } from "@/lib/auth";
import { bagItems, ensureBags, showCode } from "@/lib/bags";
import { listOrders, orderItems } from "@/lib/data";
import { dateLabel, money, qtyLabel } from "@/lib/format";

export default async function LabelsPage(props: { searchParams: Promise<{ fecha?: string; tipo?: string }> }) {
  const { actor } = await requireAdmin();
  const sp = await props.searchParams;
  const date = pickDate(sp.fecha);
  const tipo = sp.tipo === "productos" ? "productos" : "pedidos";
  const h = await headers();
  const base = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const all = listOrders(date, false);
  // AGR-05: el agregado comparte etiqueta con su pedido original (mismo número visible y misma parada).
  const orders = all.filter((o) => !o.parent_id || !all.some((p) => p.id === o.parent_id));
  const stops = orders.length;

  // FO §3.3: una etiqueta por bolsa, con su contenido. Las bolsas se calculan al cierre (o acá, si falta alguna).
  const SITE = (process.env.SITE_URL ?? base).replace(/\/$/, "");
  const data = await Promise.all(
    orders.map(async (o, idx) => {
      const items = [o, ...all.filter((c) => c.parent_id === o.id)].flatMap((x) => orderItems(x.id));
      const operative = !["creado", "pagado"].includes(o.status);
      const bags = operative ? ensureBags(o.id, actor) : [];
      const labels = await Promise.all(
        bags.map(async (b) => ({
          bag: b,
          lines: bagItems(b.id),
          // El QR lleva solo la dirección de la bolsa: ni nombre, ni teléfono, ni id interno (FO §6.7).
          qr: await QRCode.toDataURL(`${SITE}/b/${b.code}`, { margin: 0, width: 220 }),
        })),
      );
      return { o, items, labels, stop: o.route_order ?? idx + 1 };
    }),
  );
  const pending = data.filter((d) => d.labels.length === 0);

  return (
    <>
      <h1>Etiquetas del {dateLabel(date)}</h1>
      <p className="muted noprint">
        Imprimí en etiquetas de 100 × 60 mm, una por bolsa. El QR abre la bolsa (pide sesión). Primero definí el orden en
        Ruta, así la etiqueta lleva parada·bolsa; si no, va la zona y la ventana en grande.
      </p>
      <DateNav current={date} base="/admin/etiquetas" />
      <p className="noprint">
        <a className={`btn small ${tipo === "pedidos" ? "" : "ghost"}`} href={`?fecha=${date}&tipo=pedidos`}>
          Etiquetas de bolsa
        </a>{" "}
        <a className={`btn small ${tipo === "productos" ? "" : "ghost"}`} href={`?fecha=${date}&tipo=productos`}>
          Etiquetas de producto (por kilo)
        </a>
      </p>
      {orders.length === 0 && <p className="muted">No hay pedidos.</p>}
      {tipo === "pedidos" && pending.length > 0 && (
        <p className="small muted noprint" data-testid="labels-pending">
          Sin bolsas todavía (se calculan al cerrar el día): {pending.map((d) => d.o.number).join(", ")}.
        </p>
      )}
      <div className="labels">
        {tipo === "pedidos" &&
          data.flatMap(({ o, labels, stop }) =>
            labels.map(({ bag, lines, qr }, i) => (
              <div className="label" key={bag.id} data-testid={`label-${o.number}`}>
                <div className="main">
                  <span className="big">{o.route_order ? `${stop}·${bag.letter}` : `${o.zone} · ${o.delivery_window}`}</span>
                  <span className="name">{o.name}</span>
                  <span className="meta">
                    {o.number} · {o.address}
                    {!o.route_order && <> · bolsa {bag.letter}</>} · {i + 1}/{labels.length}
                    {bag.kind === "frio" && <span className="flag"> FRÍO</span>}
                  </span>
                  <span className="meta contents" data-testid="label-contents">
                    {lines.slice(0, 10).map((l) => `${l.name} ${qtyLabel(l.qty, l.unit)}`).join(" · ")}
                    {lines.length > 10 && ` · + ${lines.length - 10} más`}
                  </span>
                </div>
                <div className="qr">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={qr} alt={`QR de la bolsa ${bag.letter} de ${o.number}`} />
                  <span className="num small">{showCode(bag.code)}</span>
                </div>
              </div>
            )),
          )}
        {tipo === "productos" &&
          data.flatMap(({ o, items }) =>
            items
              .filter((i) => i.unit === "kg")
              .map((i) => {
                const kg = i.real_kg ?? i.qty;
                return (
                  <div className="label prodlabel" key={i.id}>
                    <div className="main">
                      <span className="name">{i.name}</span>
                      <span className="big">{qtyLabel(kg, "kg")}</span>
                      <span className="meta">
                        {money(i.price)}/kg · {money(Math.round(i.price * kg))}
                        <br />
                        {o.number} {i.real_kg === null && "· sin pesar"}
                      </span>
                    </div>
                  </div>
                );
              }),
          )}
      </div>
    </>
  );
}
