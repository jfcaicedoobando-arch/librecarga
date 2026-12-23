import { hasRole, TENANT_ADMINS } from "@/lib/access/permissionMatrix";
import { puedeEliminarEntrante, puedeReactivarEntrante } from "@/lib/domain/facturasEntrantes";
import type { AppRole } from "@/types/appRole";

interface Contexto {
  editable: boolean;
  organizationId: string | null;
  embarqueId: string;
  userId: string | undefined;
  role: AppRole | null;
  orgRole: AppRole | null;
}

interface Documento {
  organization_id: string;
  embarque_id: string;
  estado: string;
  subido_por: string | null;
  proveedor_factura_id: string | null;
}

const sinAcciones = { puedeCorregir: false, puedeEliminar: false, puedeReactivar: false };

/** Drizzle 0206 exige membresía en la organización activa, salvo para super_admin. */
export function permisosEntrante(ctx: Contexto, row: Documento) {
  const { editable, organizationId, embarqueId, userId, role, orgRole } = ctx;
  if (!editable || !userId || !organizationId || row.organization_id !== organizationId ||
      row.embarque_id !== embarqueId || (role !== "super_admin" && role !== orgRole)) return sinAcciones;

  const isAdmin = hasRole(TENANT_ADMINS, role);
  // En Embarques la corrección sigue reservada a operación y administración.
  const corrige = isAdmin || role === "operador";
  if (!corrige && role !== "contador" && role !== "auxiliar_contable") return sinAcciones;

  const { estado, proveedor_factura_id: proveedorFacturaId } = row;
  if (estado !== "por_capturar" && estado !== "rechazada") return sinAcciones;
  return {
    puedeCorregir: corrige && estado === "por_capturar",
    puedeEliminar: proveedorFacturaId === null && puedeEliminarEntrante({
      estado, subidoPor: row.subido_por, userId, isAdmin,
    }),
    puedeReactivar: puedeReactivarEntrante({ estado, proveedorFacturaId }),
  };
}
