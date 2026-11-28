"use server";
import { redirect } from "next/navigation";
import { fileClaim } from "@/lib/claims";

/** Reclamo del cliente desde su link (DEV-03). Pedido por número + token; el monto lo calcula el servidor. */
export async function claimAction(form: FormData) {
  const number = String(form.get("number") ?? "");
  const token = String(form.get("t") ?? "");
  const r = fileClaim(number, token, {
    itemId: Number(form.get("item")),
    kind: String(form.get("kind") ?? ""),
    qty: Number(String(form.get("qty") ?? "").replace(",", ".")),
    reason: String(form.get("reason") ?? ""),
  });
  const base = `/pedido/${encodeURIComponent(number)}?t=${encodeURIComponent(token)}`;
  redirect(r.ok ? `${base}&reclamo=${r.code}&estado=${r.status}&monto=${r.amount}` : `${base}&reclamo_error=${encodeURIComponent(r.error)}`);
}
