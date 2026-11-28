"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createOrder, getOrderByNumber } from "@/lib/data";
import { checkAddress, recordGeo } from "@/lib/geo";
import { TERMS_VERSION } from "@/lib/legal";

export type CheckoutState = { error: string } | null;

export async function placeOrder(_prev: CheckoutState, form: FormData): Promise<CheckoutState> {
  if (form.get("accept") !== "on") return { error: "Tenés que aceptar el aviso de peso aproximado." };
  if (form.get("terms") !== "on") return { error: "Tenés que aceptar los términos y la política de privacidad." };
  let items: { productId: number; qty: number }[] = [];
  try {
    const raw = JSON.parse(String(form.get("items") ?? "[]")) as unknown;
    if (Array.isArray(raw)) {
      items = raw
        .map((r) => ({ productId: Number((r as { productId: unknown }).productId), qty: Number((r as { qty: unknown }).qty) }))
        .filter((r) => Number.isInteger(r.productId));
    }
  } catch {
    return { error: "No pudimos leer el carrito. Volvé a la tienda e intentá de nuevo." };
  }
  const h = await headers();
  // En Vercel la plataforma pisa x-forwarded-for; el primer valor es la IP real del visitante.
  const ip = (h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0] ?? "").trim() || "sin-ip";
  // RUT-01: con zonas cargadas (d06), fuera de zona se rechaza en el servidor, no solo en la pantalla.
  const geo = await checkAddress(String(form.get("address") ?? ""));
  if (geo.status === "fuera") return { error: "Esa dirección está fuera de la zona de reparto por ahora." };
  if (geo.status === "ambigua") return { error: "No encontramos la dirección. Revisá calle y altura (el piso y depto van después de una coma)." };
  const res = createOrder({
    name: String(form.get("name") ?? ""),
    phone: String(form.get("phone") ?? ""),
    address: String(form.get("address") ?? ""),
    zone: String(form.get("zone") ?? ""),
    deliveryDate: String(form.get("date") ?? ""),
    window: String(form.get("window") ?? ""),
    payment: String(form.get("payment") ?? ""),
    notes: String(form.get("notes") ?? ""),
    substitution: String(form.get("substitution") ?? "reintegrar"),
    checkoutKey: String(form.get("checkout_key") ?? ""),
    termsVersion: TERMS_VERSION,
    ip,
    items,
  });
  if (!res.ok) return { error: res.error };
  const id = getOrderByNumber(res.number);
  if (id) recordGeo(id, geo);
  redirect(`/pedido/${res.number}?t=${res.token}&nuevo=1`);
}
