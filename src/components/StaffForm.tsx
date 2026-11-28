"use client";
import { useActionState } from "react";
import { createStaffAction } from "@/app/admin/actions";

export default function StaffForm() {
  const [state, action, pending] = useActionState(createStaffAction, null);
  return (
    <form action={action} className="card stack" style={{ maxWidth: 460 }}>
      <h2 style={{ fontSize: 18, margin: 0 }}>Nuevo usuario</h2>
      <label>
        Nombre
        <input name="name" required />
      </label>
      <label>
        Usuario
        <input name="login" required autoCapitalize="none" placeholder="facu" />
      </label>
      <label>
        Rol
        <select name="role" defaultValue="armador">
          <option value="armador">Armador (armado)</option>
          <option value="repartidor">Repartidor (ruta del día)</option>
          <option value="admin">Admin (todo)</option>
        </select>
      </label>
      <label>
        Clave (mínimo 10 caracteres)
        <input name="password" type="password" required minLength={10} autoComplete="new-password" />
      </label>
      <label>
        PIN de 6 números (opcional, solo armador o repartidor)
        <input name="pin" inputMode="numeric" pattern="\d{6}" autoComplete="off" />
      </label>
      {state?.error && <p className="error">{state.error}</p>}
      {state?.ok && <p className="small" data-testid="staff-ok">{state.ok}</p>}
      <button className="btn" disabled={pending}>
        Crear usuario
      </button>
    </form>
  );
}
