"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { homeFor, login, logout, requireAdmin, requireRole } from "@/lib/auth";
import type { Status } from "@/lib/config";
import { closeDay, createAddOn, getOrder, getOrderByNumber, handleNotice, saveWeights, setInvoiceNumber, setRouteOrder, updateProduct, verifyCustomer } from "@/lib/data";
import { waLink } from "@/lib/notifier";
import { transition } from "@/lib/orders";
import { confirmManualPayment } from "@/lib/payments";
import { recordRefund, resolveClaim } from "@/lib/claims";
import { saveClosing } from "@/lib/metrics";
import { acceptPurchase, receivePurchase } from "@/lib/purchases";
import { payCharge, reissueCharge } from "@/lib/reajuste";
import { createStaff, ROLES, setStaffActive, type Role } from "@/lib/staff";

export async function loginAction(_prev: { error: string } | null, form: FormData) {
  const r = await login(String(form.get("user") ?? ""), String(form.get("password") ?? ""));
  if (!r.ok) return { error: r.error };
  redirect(homeFor(r.role));
}

export async function logoutAction() {
  await logout();
  redirect("/admin/login");
}

function id(form: FormData): number {
  const n = Number(form.get("id"));
  if (!Number.isInteger(n) || n <= 0) throw new Error("id inválido");
  return n;
}

/** Cambia el estado por la única puerta (transition). Si falla, vuelve al pedido con el motivo. */
export async function transitionAction(form: FormData) {
  // Cualquier usuario del back office; transition() valida qué rol puede cada cambio.
  const { actor } = await requireRole("admin", "armador", "repartidor");
  const orderId = id(form);
  const rawAmount = String(form.get("amount") ?? "").replace(/[.$\s]/g, "");
  const amount = rawAmount === "" ? undefined : Number(rawAmount);
  const to = String(form.get("to")) as Status;
  const opts = { reason: String(form.get("reason") ?? ""), amount: Number.isInteger(amount) ? amount : undefined };
  // Confirmar un pago siempre deja el comprobante registrado (P07).
  const res =
    to === "pagado"
      ? confirmManualPayment(orderId, opts.amount, String(form.get("reference") ?? ""), actor)
      : transition(orderId, to, actor, opts);
  revalidatePath("/admin", "layout");
  const back = String(form.get("back") ?? "");
  const base = /^\/admin(\/[a-z]+)*$/.test(back) ? back : `/admin/pedidos/${orderId}`;
  if (!res.ok) redirect(`${base}?error=${encodeURIComponent(res.error)}`);
  redirect(base);
}

export async function closeDayAction(form: FormData) {
  const { actor } = await requireAdmin();
  const date = String(form.get("fecha") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("fecha inválida");
  closeDay(date, actor);
  revalidatePath("/admin", "layout");
  redirect(`/admin?fecha=${date}`);
}

export async function setRouteAction(form: FormData) {
  await requireAdmin();
  const raw = String(form.get("route") ?? "").trim();
  const n = raw === "" ? null : Number(raw);
  setRouteOrder(id(form), n !== null && Number.isInteger(n) && n > 0 ? n : null);
  revalidatePath("/admin", "layout");
}

export async function saveWeightsAction(form: FormData) {
  // Solo corrección de pesos de un pedido ya armado; el armado se hace en la estación por bolsa.
  const { actor } = await requireAdmin();
  const weights: Record<number, number | null> = {};
  for (const [k, v] of form.entries()) {
    const m = /^w_(\d+)$/.exec(k);
    if (!m) continue;
    const s = String(v).trim().replace(",", ".");
    const n = s === "" ? null : Number(s);
    weights[Number(m[1])] = n !== null && Number.isFinite(n) && n > 0 && n < 100 ? n : null;
  }
  saveWeights(id(form), weights, actor);
  revalidatePath("/admin", "layout");
}

export async function verifyCustomerAction(form: FormData) {
  const { actor } = await requireAdmin();
  // Se verifica el cliente del pedido; el id del cliente nunca viene del formulario.
  const found = getOrder(id(form));
  if (!found) throw new Error("Pedido inexistente");
  verifyCustomer(found.order.customer_id, actor);
  revalidatePath("/admin", "layout");
}

export async function updateProductAction(form: FormData) {
  const { actor } = await requireAdmin();
  updateProduct(id(form), {
    price: Math.round(Number(form.get("price"))),
    supplier: String(form.get("supplier") ?? ""),
    bulto_qty: Number(String(form.get("bulto_qty") ?? "").replace(",", ".")),
    bulto_label: String(form.get("bulto_label") ?? ""),
    active: form.get("active") === "on",
  }, actor);
  revalidatePath("/admin", "layout");
  revalidatePath("/");
}

export async function createStaffAction(_prev: { error?: string; ok?: string } | null, form: FormData) {
  const { actor } = await requireAdmin();
  const role = String(form.get("role") ?? "") as Role;
  if (!(role in ROLES)) return { error: "Rol inválido." };
  const r = createStaff(
    {
      login: String(form.get("login") ?? ""),
      name: String(form.get("name") ?? ""),
      role,
      password: String(form.get("password") ?? ""),
      pin: String(form.get("pin") ?? ""),
    },
    actor,
  );
  revalidatePath("/admin/equipo");
  return r.ok ? { ok: "Usuario creado." } : { error: r.error };
}

export async function setStaffActiveAction(form: FormData) {
  const { actor, staff } = await requireAdmin();
  const target = id(form);
  if (target === staff.id) throw new Error("No podés darte de baja a vos mismo.");
  setStaffActive(target, form.get("active") === "1", actor);
  revalidatePath("/admin/equipo");
}

export async function invoiceAction(form: FormData) {
  const { actor } = await requireAdmin();
  const orderId = id(form);
  const r = setInvoiceNumber(orderId, String(form.get("invoice") ?? ""), actor);
  redirect(r.ok ? `/admin/pedidos/${orderId}` : `/admin/pedidos/${orderId}?error=${encodeURIComponent(r.error)}`);
}

export async function noticeAction(form: FormData) {
  const { actor } = await requireAdmin();
  const status = form.get("do") === "descartar" ? "descartado" : "enviado";
  const n = handleNotice(id(form), status, actor);
  revalidatePath("/admin", "layout");
  // Abrir WhatsApp es la acción humana: el texto va prearmado, la persona lo revisa y lo manda.
  if (n && status === "enviado") redirect(waLink(n.to_phone, n.body));
  const back = String(form.get("back") ?? "");
  redirect(/^\/admin(\/[a-z]+)*(\/\d+)?$/.test(back) ? back : "/admin/avisos");
}

export async function payChargeAction(form: FormData) {
  const { actor } = await requireAdmin();
  const orderId = id(form);
  const raw = String(form.get("amount") ?? "").replace(/[.$\s]/g, "");
  const amount = Number.isInteger(Number(raw)) && raw !== "" ? Number(raw) : undefined;
  const r = payCharge(Number(form.get("charge")), amount, String(form.get("reference") ?? ""), actor);
  revalidatePath("/admin", "layout");
  redirect(r.ok ? `/admin/pedidos/${orderId}` : `/admin/pedidos/${orderId}?error=${encodeURIComponent(r.error)}`);
}

export async function reissueChargeAction(form: FormData) {
  const { actor } = await requireAdmin();
  const orderId = id(form);
  reissueCharge(orderId, actor);
  revalidatePath("/admin", "layout");
  redirect(`/admin/pedidos/${orderId}`);
}

/** Agregado cargado por el admin (pedido por WhatsApp, AGR-06). Queda su usuario en el evento. */
export async function adminAddOnAction(form: FormData) {
  const { actor } = await requireAdmin();
  const parentId = id(form);
  const items: { productId: number; qty: number }[] = [];
  for (let i = 0; i < 5; i++) {
    const pid = Number(form.get(`p${i}`));
    const qty = Number(String(form.get(`q${i}`) ?? "").replace(",", "."));
    if (pid && qty) items.push({ productId: pid, qty });
  }
  const r = createAddOn(parentId, items, actor);
  revalidatePath("/admin", "layout");
  if (!r.ok) redirect(`/admin/pedidos/${parentId}?error=${encodeURIComponent(r.error)}`);
  const child = getOrderByNumber(r.number);
  redirect(`/admin/pedidos/${child ?? parentId}`);
}

/** P13: aceptar los bultos de un puesto (sugerido vs aceptado queda guardado). */
export async function acceptPurchaseAction(form: FormData) {
  const { actor } = await requireAdmin();
  const date = String(form.get("fecha") ?? "");
  const bultos: Record<number, number> = {};
  for (const [k, v] of form.entries()) {
    const m = /^b_(\d+)$/.exec(k);
    if (m) bultos[Number(m[1])] = Number(String(v).trim());
  }
  const r = acceptPurchase(date, bultos, actor);
  revalidatePath("/admin", "layout");
  redirect(`/admin/compras?fecha=${encodeURIComponent(date)}${r.ok ? "" : `&error=${encodeURIComponent(r.error)}`}`);
}

/** P13: cargar lo recibido de un producto. */
export async function receivePurchaseAction(form: FormData) {
  const { actor } = await requireAdmin();
  const date = String(form.get("fecha") ?? "");
  const num = (k: string) => Number(String(form.get(k) ?? "").trim().replace(/\./g, "").replace(",", "."));
  const dec = (k: string) => Number(String(form.get(k) ?? "").trim().replace(",", "."));
  const r = receivePurchase(date, Number(form.get("product")), { receivedQty: dec("received"), costTotal: num("cost"), discardQty: dec("discard") || 0 }, actor);
  revalidatePath("/admin", "layout");
  redirect(`/admin/compras?fecha=${encodeURIComponent(date)}${r.ok ? "" : `&error=${encodeURIComponent(r.error)}`}`);
}

/** P17: aprobar (saldo o reposición), rechazar con motivo o registrar la devolución por transferencia. */
export async function resolveClaimAction(form: FormData) {
  const { actor } = await requireAdmin();
  const claimId = Number(form.get("claim"));
  const what = String(form.get("do"));
  const note = String(form.get("note") ?? "");
  const r =
    what === "devolver"
      ? recordRefund(claimId, { receiptRef: String(form.get("receipt") ?? "") }, actor)
      : resolveClaim(claimId, what === "rechazar" ? { decision: "rechazar", note } : { decision: "aprobar", resolution: what === "reposicion" ? "reposicion" : "saldo", note }, actor);
  revalidatePath("/admin", "layout");
  redirect(`/admin/incidencias${r.ok ? "" : `?error=${encodeURIComponent(r.error)}`}`);
}

/** P19 (tablero P18): guarda una versión nueva del cierre del día. */
export async function saveClosingAction(form: FormData) {
  const { actor } = await requireAdmin();
  const date = String(form.get("fecha") ?? "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) saveClosing(date, actor, String(form.get("notes") ?? ""));
  revalidatePath("/admin", "layout");
  redirect(`/admin/cierre?fecha=${encodeURIComponent(date)}`);
}
