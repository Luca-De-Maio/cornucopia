"use server";
import { headers } from "next/headers";
import { requestWithdrawal } from "@/lib/claims";

export type WithdrawalState = { error: string } | { code: string } | null;

export async function withdrawalAction(_prev: WithdrawalState, form: FormData): Promise<WithdrawalState> {
  const h = await headers();
  const ip = (h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0] ?? "").trim() || "sin-ip";
  const r = requestWithdrawal({
    number: String(form.get("number") ?? ""),
    phone: String(form.get("phone") ?? ""),
    reason: String(form.get("reason") ?? ""),
    ip,
  });
  return r.ok ? { code: r.code } : { error: r.error };
}
