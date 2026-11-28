import { requireAdmin } from "@/lib/auth";
import { listProducts } from "@/lib/data";
import { unitShort } from "@/lib/format";
import { updateProductAction } from "../../actions";

export default async function ProductsPage() {
  await requireAdmin();
  const products = listProducts(false);
  return (
    <>
      <h1>Productos y precios</h1>
      <p className="muted">
        Actualizá los precios cada semana con la cotización del Mercado. «Bulto» es cuántas unidades de venta trae (kilos,
        unidades o maples): con eso se arma la lista de compra. Un producto inactivo no aparece en la tienda.
      </p>
      <div className="card tw">
        <table>
          <thead>
            <tr>
              <th>Producto</th>
              <th>Precio</th>
              <th>Proveedor</th>
              <th>Bulto (cantidad)</th>
              <th>Bulto (descripción)</th>
              <th>Activo</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {products.map((p) => {
              const f = `p-${p.id}`;
              return (
                <tr key={p.id}>
                  <td>
                    {p.name}
                    <div className="muted small">por {unitShort(p.unit)} · {p.storage}</div>
                    <form id={f} action={updateProductAction}>
                      <input type="hidden" name="id" value={p.id} />
                    </form>
                  </td>
                  <td><input form={f} name="price" defaultValue={p.price} inputMode="numeric" style={{ width: 100 }} aria-label={`Precio de ${p.name}`} /></td>
                  <td><input form={f} name="supplier" defaultValue={p.supplier} style={{ minWidth: 180 }} /></td>
                  <td><input form={f} name="bulto_qty" defaultValue={p.bulto_qty} inputMode="decimal" style={{ width: 80 }} /></td>
                  <td><input form={f} name="bulto_label" defaultValue={p.bulto_label} style={{ minWidth: 150 }} /></td>
                  <td><input form={f} type="checkbox" name="active" defaultChecked={!!p.active} style={{ width: "auto" }} /></td>
                  <td><button form={f} className="btn small ghost">Guardar</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
