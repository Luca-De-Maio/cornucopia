"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { acceptBags, addBag, bagByCode, removeBag } from "@/lib/bags";
import { closeBag, resolveItem, reviewBag, startBag, type ItemAction } from "@/lib/packing";

/** Todas las acciones de la estación: admin o armador. La bolsa sale del código validado en la base. */
export async function bagAction(form: FormData) {
  const { actor } = await requireRole("admin", "armador");
  const bag = bagByCode(String(form.get("code") ?? ""));
  if (!bag) redirect("/admin/armado");
  const what = String(form.get("do"));
  let to = `/b/${bag.code}`;
  let r: { ok: boolean; error?: string } = { ok: true };
  if (what === "aceptar") acceptBags(bag.order_id, actor);
  if (what === "empezar") r = startBag(bag.id, actor);
  if (what === "item") {
    const itemId = Number(form.get("item"));
    const kind = String(form.get("kind"));
    const kg = Number(String(form.get("kg") ?? "").replace(",", "."));
    const action: ItemAction =
      kind === "peso" ? { kind: "peso", kg } :
      kind === "ok" ? { kind: "ok" } :
      kind === "reemplazar" ? { kind: "falta", mode: "reemplazar", productId: Number(form.get("product")) } :
      { kind: "falta", mode: "reintegrar" };
    r = resolveItem(bag.id, itemId, action, actor);
  }
  if (what === "control") r = reviewBag(bag.id, actor);
  if (what === "cerrar") {
    r = closeBag(bag.id, actor);
    if (r.ok) to = "/admin/armado";
  }
  if (what === "sumar") {
    const nb = addBag(bag.order_id, form.get("kind") === "frio" ? "frio" : "ambiente", actor);
    to = `/b/${nb.code}`;
  }
  if (what === "quitar") {
    r = removeBag(bag.id, actor);
    if (r.ok) to = "/admin/armado";
  }
  revalidatePath("/admin", "layout");
  redirect(r.ok ? to : `/b/${bag.code}?error=${encodeURIComponent(r.error ?? "No se pudo.")}`);
}
