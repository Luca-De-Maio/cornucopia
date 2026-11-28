"use client";
import { useActionState } from "react";
import { loginAction } from "../actions";

export default function LoginPage() {
  const [state, action, pending] = useActionState(loginAction, null);
  return (
    <main className="wrap" style={{ maxWidth: 420, paddingTop: 64 }}>
      <h1>Back office</h1>
      <form action={action} className="card stack">
        <label>
          Usuario
          <input name="user" required autoFocus autoCapitalize="none" autoComplete="username" />
        </label>
        <label>
          Clave o PIN
          <input type="password" name="password" required autoComplete="current-password" />
        </label>
        {state?.error && <p className="error">{state.error}</p>}
        <button className="btn" disabled={pending}>
          Entrar
        </button>
      </form>
    </main>
  );
}
