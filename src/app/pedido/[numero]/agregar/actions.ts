"use server";
import { redirect } from "next/navigation";
import { createAddOn, getOrderPublic } from "@/lib/data";

/** El cliente suma productos desde su link (AGR-01..03). Padre identificado por número + token, nunca por id. */
export async function addOnAction(form: FormData) {
  const number = String(form.get("number") ?? "");
  const token = String(form.get("t") ?? "");
  const found = getOrderPublic(number, token);
  if (!found) redirect("/");
  const items: { productId: number; qty: number }[] = [];
  for (const [k, v] of form.entries()) {
    const m = /^q_(\d+)$/.exec(k);
    const qty = Number(String(v).replace(",", "."));
    if (m && String(v).trim() !== "" && qty !== 0) items.push({ productId: Number(m[1]), qty });
  }
  const r = createAddOn(found.order.id, items, { kind: "cliente", id: `cliente:${found.order.customer_id}` }, {
    checkoutKey: String(form.get("checkout_key") ?? ""),
  });
  if (!r.ok) redirect(`/pedido/${number}/agregar?t=${encodeURIComponent(token)}&error=${encodeURIComponent(r.error)}`);
  redirect(`/pedido/${r.number}?t=${r.token}&nuevo=1`);
}
