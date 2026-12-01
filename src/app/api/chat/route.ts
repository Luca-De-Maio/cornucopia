import Anthropic from "@anthropic-ai/sdk";
import { askChat, chatEnabled, cleanTurns } from "@/lib/chat";
import { listProducts } from "@/lib/data";

export const dynamic = "force-dynamic";

// Topes en memoria del proceso: alcanzan para el piloto. Si el servicio cae o se pasan, la tienda sigue igual.
const PER_IP_HOUR = Number(process.env.CHAT_PER_IP_HOUR ?? 30);
const PER_DAY = Number(process.env.CHAT_DAILY_MAX ?? 400);
const hits = new Map<string, number[]>();
let day = { key: "", count: 0 };

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

function allowed(ip: string, now = Date.now()): boolean {
  const today = new Date(now).toISOString().slice(0, 10);
  if (day.key !== today) day = { key: today, count: 0 };
  if (day.count >= PER_DAY) return false;
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= PER_IP_HOUR) return false;
  recent.push(now);
  hits.set(ip, recent);
  day.count++;
  return true;
}

export async function POST(req: Request) {
  if (!chatEnabled()) return json({ error: "El asistente no está disponible." }, 404);
  const ip = (req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0] ?? "").trim() || "sin-ip";

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Pedido inválido." }, 400);
  }
  const turns = cleanTurns((body as { turns?: unknown })?.turns);
  if (!turns) return json({ error: "La conversación es muy larga o vino mal. Empezá una nueva." }, 400);
  if (!allowed(ip)) return json({ error: "Muchos mensajes seguidos. Probá en un rato o armá el pedido a mano." }, 429);

  try {
    const reply = await askChat(turns, listProducts());
    if (!reply) return json({ error: "No pude armar eso. Probá contarlo de otra forma." }, 502);
    return json(reply);
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return json({ error: "El asistente está ocupado. Probá en un minuto." }, 503);
    if (err instanceof Anthropic.APIError) {
      console.error("chat: API", err.status, err.message);
      return json({ error: "El asistente no responde ahora. Podés armar el pedido a mano." }, 503);
    }
    console.error("chat:", err);
    return json({ error: "El asistente no responde ahora. Podés armar el pedido a mano." }, 503);
  }
}
