"use client";
import { useActionState } from "react";
import { withdrawalAction, type WithdrawalState } from "@/app/arrepentimiento/actions";

export default function WithdrawalForm() {
  const [state, action, pending] = useActionState<WithdrawalState, FormData>(withdrawalAction, null);
  if (state && "code" in state) {
    return (
      <div className="card" role="status">
        <p>
          Recibimos tu solicitud. Tu código de trámite es <strong data-testid="tramite">{state.code}</strong>.
        </p>
        <p className="small muted">Guardalo. Te contactamos al teléfono del pedido para seguir el trámite.</p>
      </div>
    );
  }
  return (
    <form action={action} className="card stack">
      <label>
        Número de pedido
        <input name="number" required placeholder="V-0142" autoCapitalize="characters" />
      </label>
      <label>
        Teléfono con el que hiciste el pedido
        <input name="phone" required inputMode="tel" autoComplete="tel" />
      </label>
      <label>
        Comentario (opcional)
        <textarea name="reason" rows={3} maxLength={500} />
      </label>
      {state && "error" in state && <p className="error">{state.error}</p>}
      <button className="btn" disabled={pending}>
        Pedir la revocación
      </button>
    </form>
  );
}
