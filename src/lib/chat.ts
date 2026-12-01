// Asistente que arma el carrito (propuesta L4, d14). Propone productos del catálogo con cantidades;
// el cliente los suma a su carrito y confirma como siempre. No toca checkout, pagos, saldo ni pedidos.
// Al modelo no sale nada personal: solo el catálogo público y lo que la persona escribe en el chat.
import Anthropic from "@anthropic-ai/sdk";
import { BRAND, MIN_ORDER } from "./config";
import { lineAmount } from "./logic";
import type { Product } from "./types";

export const CHAT_MODEL = process.env.CHAT_MODEL ?? "claude-opus-5-5";
export const MAX_TURNS = 12;
export const MAX_CHARS = 600;
export const MAX_LINES = 15;

/** El chat está prendido solo con CHAT_ENABLED=1 y una credencial de la API. Si no, la tienda funciona igual. */
export function chatEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.CHAT_ENABLED === "1" && !!(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN);
}

export type ChatTurn = { role: "user" | "assistant"; content: string };
export type ProposalLine = { productId: number; name: string; qty: number; unit: Product["unit"]; amount: number };
export type ChatReply = { message: string; lines: ProposalLine[]; subtotal: number };

/** Lo que devuelve el modelo, con formato fijo (structured outputs). */
const OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    mensaje: { type: "string", description: "Lo que le decís a la persona, breve y en voseo." },
    items: {
      type: "array",
      description: "Pedido propuesto completo. Vacío si todavía hacés una pregunta.",
      items: {
        type: "object",
        properties: {
          id: { type: "integer", description: "id del producto en el catálogo" },
          cantidad: { type: "number", description: "en la unidad del producto, múltiplo de su paso" },
        },
        required: ["id", "cantidad"],
        additionalProperties: false,
      },
    },
  },
  required: ["mensaje", "items"],
  additionalProperties: false,
} as const;

function catalogText(products: Product[]): string {
  return products
    .map((p) => {
      const unit = p.unit === "kg" ? "kg" : p.unit === "maple" ? "maple de 30" : p.presentation || "unidad";
      return `${p.id} | ${p.name} | ${p.category} | ${unit} | paso ${p.step} | $${p.price} por ${p.unit === "kg" ? "kg" : "unidad de venta"}`;
    })
    .join("\n");
}

/** Prompt fijo: el catálogo cambia poco, así queda en caché entre mensajes. */
export function systemPrompt(products: Product[]): string {
  return `Sos el asistente de ${BRAND}, una verdulería online de CABA: frutas y verduras del Mercado Central, directo a tu casa.
Tu trabajo es armar el carrito de la persona a partir de lo que necesita ("somos 2, para una semana", "armame para 15 días", "quiero hacer ensaladas", "sin picante").

Cómo trabajás:
- Usás solo productos del catálogo de abajo, por su id. Si piden algo que no está, lo decís y ofrecés lo más parecido.
- Cantidades en la unidad del producto y en múltiplos de su paso (si el paso es 0.5 kg, 1.5 está bien y 1.2 no).
- Calculá cantidades realistas para un hogar argentino: personas × días, cuánto se come de cada cosa y cuánto dura (las hojas y la fruta blanda duran pocos días; papa, cebolla y zapallo, semanas).
- Un pedido típico lleva 4 o 5 frutas y 4 o 5 verduras; no más de ${MAX_LINES} productos. Podés sumar uno de estación para probar, y lo aclarás.
- Si falta un dato clave (cuántas personas o para cuántos días), hacé una sola pregunta corta y dejá items vacío. Si se puede suponer, proponé directo y decí qué supusiste.
- Cada vez que propongas, mandá en items el pedido completo (no solo lo que cambia). Si piden cambios, devolvé la lista entera actualizada.
- El envío es gratis desde $${MIN_ORDER.toLocaleString("es-AR")}. Los precios y el total los calcula la tienda: no los inventes ni los repitas uno por uno.
- No pidas ni aceptes datos personales (nombre, teléfono, dirección, mail). El pedido se confirma después, en el checkout.
- No prometas horarios de entrega, descuentos ni promociones. Para eso, que escriban por WhatsApp.
- Si te hablan de otra cosa, volvé amablemente al pedido.
- Escribí como una persona de acá: voseo, frases cortas, sin listas largas ni emojis de más. En mensaje no repitas la lista de productos: la persona la ve abajo.

Catálogo (id | producto | categoría | unidad | paso | precio):
${catalogText(products)}`;
}

/** Normaliza la propuesta del modelo contra el catálogo: ids que existen, múltiplos del paso, topes razonables. */
export function normalizeProposal(raw: { id: number; cantidad: number }[], products: Product[]): ProposalLine[] {
  const byId = new Map(products.map((p) => [p.id, p]));
  const seen = new Set<number>();
  const lines: ProposalLine[] = [];
  for (const it of raw) {
    const p = byId.get(Number(it.id));
    if (!p || seen.has(p.id) || !Number.isFinite(it.cantidad)) continue;
    const cap = p.unit === "kg" ? 15 : 30;
    const steps = Math.round(Math.min(Math.max(it.cantidad, p.step), cap) / p.step);
    const qty = Math.round(Math.max(1, steps) * p.step * 100) / 100;
    seen.add(p.id);
    lines.push({ productId: p.id, name: p.name, qty, unit: p.unit, amount: lineAmount(p.price, qty) });
    if (lines.length >= MAX_LINES) break;
  }
  return lines;
}

/** Valida la conversación que manda el navegador antes de reenviarla. */
export function cleanTurns(input: unknown): ChatTurn[] | null {
  if (!Array.isArray(input) || input.length === 0) return null;
  const turns: ChatTurn[] = [];
  for (const t of input) {
    if (!t || typeof t !== "object") return null;
    const { role, content } = t as Record<string, unknown>;
    if ((role !== "user" && role !== "assistant") || typeof content !== "string") return null;
    const text = content.trim().slice(0, role === "user" ? MAX_CHARS : 4000);
    if (!text) return null;
    turns.push({ role, content: text });
  }
  if (turns[0].role !== "user" || turns[turns.length - 1].role !== "user") return null;
  for (let i = 1; i < turns.length; i++) if (turns[i].role === turns[i - 1].role) return null;
  if (turns.filter((t) => t.role === "user").length > MAX_TURNS) return null;
  return turns;
}

let client: Anthropic | null = null;

export async function askChat(turns: ChatTurn[], products: Product[]): Promise<ChatReply | null> {
  client ??= new Anthropic({ maxRetries: 1, timeout: 45_000 });
  const res = await client.beta.messages.create({
    model: CHAT_MODEL,
    max_tokens: 4000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    cache_control: { type: "ephemeral" },
    system: systemPrompt(products),
    output_config: { effort: "low", format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
    messages: turns.map((t) => ({ role: t.role, content: t.content })),
  });
  if (res.stop_reason === "refusal" || res.stop_reason === "max_tokens") return null;
  const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  let parsed: { mensaje?: unknown; items?: unknown };
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed.mensaje !== "string" || !Array.isArray(parsed.items)) return null;
  const lines = normalizeProposal(parsed.items as { id: number; cantidad: number }[], products);
  return { message: parsed.mensaje, lines, subtotal: lines.reduce((s, l) => s + l.amount, 0) };
}
