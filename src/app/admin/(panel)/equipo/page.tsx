import StaffForm from "@/components/StaffForm";
import { requireAdmin } from "@/lib/auth";
import { listStaff, ROLES } from "@/lib/staff";
import { setStaffActiveAction } from "../../actions";

export default async function TeamPage() {
  const { staff: me } = await requireAdmin();
  const team = listStaff();
  return (
    <>
      <h1>Equipo</h1>
      <p className="muted">
        Cada persona entra con su usuario. Las sesiones duran 12 horas. Dar de baja a alguien cierra todas sus sesiones al
        instante. A los 5 intentos fallidos el usuario queda bloqueado 15 minutos.
      </p>
      <div className="cols">
        <div className="card tw">
          <table>
            <thead>
              <tr>
                <th>Usuario</th>
                <th>Rol</th>
                <th>PIN</th>
                <th>Sesiones</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {team.map((s) => (
                <tr key={s.id} data-testid={`staff-${s.login}`} className={s.active ? "" : "muted"}>
                  <td>
                    {s.name}
                    <div className="small muted">{s.login}</div>
                  </td>
                  <td>{ROLES[s.role]}</td>
                  <td>{s.has_pin ? "Sí" : "—"}</td>
                  <td className="num">{s.open_sessions}</td>
                  <td>
                    {s.id !== me.id && (
                      <form action={setStaffActiveAction}>
                        <input type="hidden" name="id" value={s.id} />
                        <input type="hidden" name="active" value={s.active ? "0" : "1"} />
                        <button className={`btn small ${s.active ? "warn" : "ghost"}`}>{s.active ? "Dar de baja" : "Reactivar"}</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <StaffForm />
      </div>
    </>
  );
}
