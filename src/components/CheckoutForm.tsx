"use client";
import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { placeOrder, type CheckoutState } from "@/app/checkout/actions";
import { useCart } from "@/lib/cart";
import { CUTOFF_HOUR, SUBSTITUTIONS, WEIGHT_TOLERANCE } from "@/lib/config";
import { money, qtyLabel } from "@/lib/format";
import { quote } from "@/lib/logic";
import type { Product } from "@/lib/types";

type Opt = { value: string; label: string };

export default function CheckoutForm(props: { products: Product[]; dates: Opt[]; windows: string[]; zones: string[]; payments: Opt[] }) {
  const { cart, ready } = useCart();
  const [state, action, pending] = useActionState<CheckoutState, FormData>(placeOrder, null);
  // Clave de idempotencia: una por apertura del checkout. Apretar dos veces no crea dos pedidos.
  const [checkoutKey, setCheckoutKey] = useState("");
  useEffect(() => setCheckoutKey(crypto.randomUUID()), []);
  const byId = new Map(props.products.map((p) => [p.id, p]));
  const lines = Object.entries(cart)
    .map(([id, qty]) => ({ product: byId.get(Number(id))!, qty }))
    .filter((l) => l.product);
  const q = quote(lines);
  const hasKg = lines.some((l) => l.product.unit === "kg");

  if (ready && lines.length === 0) {
    return (
      <p>
        Tu carrito está vacío. <Link href="/">Volver a la tienda</Link>
      </p>
    );
  }

  return (
    <div className="cols">
      <form action={action} className="card stack">
        <input type="hidden" name="checkout_key" value={checkoutKey} />
        <input type="hidden" name="items" value={JSON.stringify(lines.map((l) => ({ productId: l.product.id, qty: l.qty })))} />
        <div className="two">
          <label>
            Nombre
            <input name="name" required autoComplete="name" />
          </label>
          <label>
            Celular (WhatsApp)
            <input name="phone" required inputMode="tel" autoComplete="tel" placeholder="11 2345 6789" />
          </label>
        </div>
        <label>
          Dirección, piso y depto
          <input name="address" required autoComplete="street-address" />
        </label>
        <div className="two">
          <label>
            Zona
            <select name="zone" required defaultValue="">
              <option value="" disabled>
                Elegí tu zona
              </option>
              {props.zones.map((z) => (
                <option key={z}>{z}</option>
              ))}
            </select>
          </label>
          <label>
            Cómo pagás
            <select name="payment" required defaultValue={props.payments[0]?.value}>
              {props.payments.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="two">
          <label>
            Día de entrega
            <select name="date" required>
              {props.dates.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Ventana horaria
            <select name="window" required>
              {props.windows.map((w) => (
                <option key={w}>{w}</option>
              ))}
            </select>
          </label>
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          Los pedidos cierran a las {CUTOFF_HOUR} h del día anterior a la entrega.
        </p>
        <label>
          Notas para la entrega (opcional)
          <textarea name="notes" rows={2} maxLength={500} placeholder="Timbre, portero, preferencias de maduración…" />
        </label>
        <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="small">Si falta algún producto</legend>
          {Object.entries(SUBSTITUTIONS).map(([value, label]) => (
            <label key={value} className="check">
              <input type="radio" name="substitution" value={value} defaultChecked={value === "reintegrar"} />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
        <label className="check">
          <input type="checkbox" name="accept" required />
          <span>
            Entiendo que {hasKg ? "los productos por kilo" : "algunos productos"} se pesan al armar el pedido. El peso puede
            variar hasta ±{Math.round(WEIGHT_TOLERANCE * 100)} % y la diferencia se ajusta en mi saldo para el próximo pedido.
          </span>
        </label>
        {state?.error && <p className="error" role="alert">{state.error}</p>}
        <label className="check">
          <input type="checkbox" name="terms" required />
          <span>
            Leí y acepto los{" "}
            <Link href="/terminos" target="_blank">
              términos
            </Link>{" "}
            y la{" "}
            <Link href="/privacidad" target="_blank">
              política de privacidad
            </Link>
            .
          </span>
        </label>
        <button className="btn" type="submit" disabled={pending || !ready || !checkoutKey || lines.length === 0} data-testid="place-order">
          {pending ? "Enviando…" : `Confirmar pedido por ${money(q.total)}`}
        </button>
      </form>

      <aside className="card">
        <h2 style={{ fontSize: 18 }}>Resumen</h2>
        <table>
          <tbody>
            {lines.map((l) => (
              <tr key={l.product.id}>
                <td>
                  {l.product.name}
                  <div className="muted small">{qtyLabel(l.qty, l.product.unit)}</div>
                </td>
                <td className="r num">{money(Math.round(l.product.price * l.qty))}</td>
              </tr>
            ))}
            <tr>
              <td>Envío</td>
              <td className="r num">{q.shipping ? money(q.shipping) : "Gratis"}</td>
            </tr>
            <tr className="total">
              <td>Total estimado</td>
              <td className="r num" data-testid="checkout-total">
                {money(q.total)}
              </td>
            </tr>
          </tbody>
        </table>
        <p className="muted small">Si tenés saldo de un pedido anterior, se descuenta al confirmar.</p>
        <p className="small" style={{ color: "var(--green)", fontWeight: 600 }}>
          Garantía 100 %: si un producto no cumple con la calidad, te devolvemos lo que pagaste por él.
        </p>
        <Link href="/" className="small">
          Seguir comprando
        </Link>
      </aside>
    </div>
  );
}
