// Job del cierre (P05): lo llama el cron de la plataforma con «Authorization: Bearer $CRON_SECRET».
// Sin secreto configurado, la ruta no existe. La respuesta lleva solo conteos, nunca datos de clientes.
import crypto from "node:crypto";
import { runCutoffJob } from "@/lib/data";

export const dynamic = "force-dynamic";

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET ?? "";
  if (secret.length < 16) return false;
  const got = req.headers.get("authorization") ?? "";
  const a = crypto.createHash("sha256").update(got).digest();
  const b = crypto.createHash("sha256").update(`Bearer ${secret}`).digest();
  return crypto.timingSafeEqual(a, b);
}

async function handle(req: Request) {
  if (!authorized(req)) return new Response("Not Found", { status: 404 });
  return Response.json(runCutoffJob());
}

export const GET = handle;
export const POST = handle;
