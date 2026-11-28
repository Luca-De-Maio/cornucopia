"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { deliverBag, failDelivery, loadBag } from "@/lib/delivery";
import { todayAR } from "@/lib/logic";

/** Cargar o entregar por código (escaneado o tipeado). La fecha es la de hoy, del servidor. */
export async function scanAction(form: FormData) {
  const { actor } = await requireRole("admin", "repartidor");
  const code = String(form.get("code") ?? "");
  const manual = form.get("manual") === "1";
  const r = form.get("do") === "entregar" ? deliverBag(code, actor, todayAR(), { manual }) : loadBag(code, actor, todayAR(), { manual });
  revalidatePath("/admin", "layout");
  redirect(`/admin/reparto?${r.ok ? `ok=${encodeURIComponent(r.message)}` : `error=${encodeURIComponent(r.error)}`}`);
}

export async function failAction(form: FormData) {
  const { actor } = await requireRole("admin", "repartidor");
  const r = failDelivery(Number(form.get("id")), String(form.get("reason") ?? ""), actor);
  revalidatePath("/admin", "layout");
  redirect(`/admin/reparto?${r.ok ? `ok=${encodeURIComponent(r.message)}` : `error=${encodeURIComponent(r.error)}`}`);
}
