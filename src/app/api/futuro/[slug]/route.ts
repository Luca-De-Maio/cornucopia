// Rutas reservadas para funciones diferidas (DIF-*). Hoy todas responden 404: ver src/lib/features.ts.
import { dispatchFuture, FUTURE_HANDLERS } from "@/lib/features";

type Ctx = { params: Promise<{ slug: string }> };

async function handle(req: Request, ctx: Ctx): Promise<Response> {
  const { slug } = await ctx.params;
  return dispatchFuture(slug, req, process.env, FUTURE_HANDLERS);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
