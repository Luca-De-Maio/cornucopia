import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { pendingNotices } from "@/lib/data";
import { ROLES } from "@/lib/staff";
import { BRAND } from "@/lib/config";
import { logoutAction } from "../actions";
import "../admin.css";

export const dynamic = "force-dynamic";

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const { staff } = await requireRole("admin", "armador", "repartidor");
  const admin = staff.role === "admin";
  const notices = admin ? pendingNotices().length : 0;
  return (
    <>
      <nav className="adminbar">
        <div className="wrap">
          <strong>{BRAND} · back office</strong>
          {admin && <Link href="/admin">Pedidos</Link>}
          {admin && <Link href="/admin/compras">Compra</Link>}
          {staff.role !== "repartidor" && <Link href="/admin/armado">Armado</Link>}
          {admin && <Link href="/admin/etiquetas">Etiquetas</Link>}
          {staff.role !== "armador" && <Link href="/admin/ruta">Ruta</Link>}
          {staff.role !== "armador" && <Link href="/admin/reparto">Reparto</Link>}
          {admin && <Link href="/admin/productos">Productos</Link>}
          {admin && <Link href="/admin/avisos">Avisos{notices ? ` (${notices})` : ""}</Link>}
          {admin && <Link href="/admin/incidencias">Incidencias</Link>}
          {admin && <Link href="/admin/cierre">Cierre</Link>}
          {admin && <Link href="/admin/equipo">Equipo</Link>}
          <span className="sp" />
          <span className="small" data-testid="whoami">
            {staff.name} · {ROLES[staff.role]}
          </span>
          <form action={logoutAction}>
            <button className="btn ghost small">Salir</button>
          </form>
        </div>
      </nav>
      <main className="wrap admin">{children}</main>
    </>
  );
}
