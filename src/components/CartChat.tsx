"use client";
import { useEffect, useRef, useState } from "react";
import { money, qtyLabel } from "@/lib/format";
import type { ChatReply, ProposalLine } from "@/lib/chat";

type Msg = { role: "user" | "assistant"; text: string; lines?: ProposalLine[]; subtotal?: number; added?: boolean };

const EXAMPLES = ["Somos 2, armame para una semana", "Armame para 15 días, somos 4", "Quiero hacer ensaladas toda la semana"];

/** Cómo se le devuelve al modelo lo que propuso: el texto más la lista con ids, para que pueda corregirla. */
function asTurn(m: Msg): { role: "user" | "assistant"; content: string } {
  if (m.role === "user" || !m.lines?.length) return { role: m.role, content: m.text };
  const list = m.lines.map((l) => `${l.productId} ${l.name} ${l.qty}`).join("; ");
  return { role: "assistant", content: `${m.text}\n\n[Pedido propuesto (id producto cantidad): ${list}]` };
}

export default function CartChat({ onAdd }: { onAdd: (items: { productId: number; qty: number }[]) => void }) {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [msgs, busy, open]);

  async function send(raw: string) {
    const t = raw.trim();
    if (!t || busy) return;
    const next = [...msgs, { role: "user" as const, text: t }];
    setMsgs(next);
    setText("");
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ turns: next.map(asTurn) }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<ChatReply> & { error?: string };
      if (!res.ok || typeof data.message !== "string") {
        setError(data.error ?? "El asistente no responde ahora. Podés armar el pedido a mano.");
        setMsgs(msgs); // se saca el mensaje sin respuesta para que la conversación quede pareja
        setText(t);
        return;
      }
      setMsgs([...next, { role: "assistant", text: data.message, lines: data.lines ?? [], subtotal: data.subtotal ?? 0 }]);
    } catch {
      setError("Sin conexión. Probá de nuevo.");
      setMsgs(msgs);
      setText(t);
    } finally {
      setBusy(false);
    }
  }

  function add(i: number) {
    const m = msgs[i];
    if (!m.lines?.length) return;
    onAdd(m.lines.map((l) => ({ productId: l.productId, qty: l.qty })));
    setMsgs(msgs.map((x, j) => (j === i ? { ...x, added: true } : x)));
  }

  if (!open)
    return (
      <button type="button" className="chat-fab" onClick={() => setOpen(true)} data-testid="chat-open">
        Armame el pedido
      </button>
    );

  return (
    <section className="chat-panel" aria-label="Asistente que arma el pedido" data-testid="chat-panel">
      <header>
        <strong>Armame el pedido</strong>
        <button type="button" aria-label="Cerrar" onClick={() => setOpen(false)}>
          ×
        </button>
      </header>
      <div className="chat-log" aria-live="polite">
        {msgs.length === 0 && (
          <div className="chat-hello">
            <p>Contame para cuántos son y para cuántos días, y te armo el carrito. Después lo revisás y lo cambiás como quieras.</p>
            <div className="chat-examples">
              {EXAMPLES.map((e) => (
                <button key={e} type="button" onClick={() => send(e)}>
                  {e}
                </button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`chat-msg ${m.role}`}>
            <p>{m.text}</p>
            {m.role === "assistant" && !!m.lines?.length && (
              <div className="chat-prop" data-testid="chat-proposal">
                <ul>
                  {m.lines.map((l) => (
                    <li key={l.productId}>
                      <span>{l.name}</span>
                      <span className="num">{qtyLabel(l.qty, l.unit)}</span>
                      <span className="num">{money(l.amount)}</span>
                    </li>
                  ))}
                </ul>
                <p className="chat-total num">
                  Total estimado <strong>{money(m.subtotal ?? 0)}</strong>
                </p>
                <button type="button" className="btn citrus small" onClick={() => add(i)} disabled={m.added}>
                  {m.added ? "Sumado al carrito" : "Sumar al carrito"}
                </button>
              </div>
            )}
          </div>
        ))}
        {busy && <p className="chat-msg assistant muted">Armando…</p>}
        <div ref={end} />
      </div>
      {error && <p className="chat-error">{error}</p>}
      <p className="chat-note">No escribas datos personales. Lo que pongas acá se procesa con un servicio de IA externo.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ej.: somos 3, para la semana, sin cebolla"
          maxLength={600}
          aria-label="Mensaje para el asistente"
          disabled={busy}
        />
        <button type="submit" className="btn small" disabled={busy || !text.trim()}>
          Enviar
        </button>
      </form>
    </section>
  );
}
