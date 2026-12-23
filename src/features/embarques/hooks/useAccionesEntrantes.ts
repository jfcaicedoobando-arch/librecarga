import { useState } from "react";
import type { FacturaEntranteRow } from "@/features/cxp/services";
import { permisosEntrante } from "@/features/embarques/domain/permisosEntrante";
import { useAuth } from "@/lib/contexts/AuthContext";

interface Seleccion {
  accion: keyof ReturnType<typeof permisosEntrante>;
  fila: FacturaEntranteRow;
}

export function useAccionesEntrantes(
  filas: FacturaEntranteRow[],
  contexto: { editable: boolean; organizationId: string | null; embarqueId: string },
) {
  const { user, effectiveRole, orgRole } = useAuth();
  const [seleccion, setSeleccion] = useState<Seleccion | null>(null);
  const permisos = (fila: FacturaEntranteRow) =>
    permisosEntrante({ ...contexto, userId: user?.id, role: effectiveRole, orgRole }, fila);

  // Revalidar también el diálogo si se captura el documento o cambia el acceso mientras está abierto.
  const actual = seleccion && filas.find((fila) => fila.id === seleccion.fila.id);
  const vigente = seleccion && actual && permisos(actual)[seleccion.accion] ? seleccion : null;
  if (seleccion && !vigente) setSeleccion(null);

  return {
    permisos,
    onEliminar: (fila: FacturaEntranteRow) => setSeleccion({ accion: "puedeEliminar", fila }),
    onReactivar: (fila: FacturaEntranteRow) => setSeleccion({ accion: "puedeReactivar", fila }),
    onCorregir: (fila: FacturaEntranteRow) => setSeleccion({ accion: "puedeCorregir", fila }),
    cerrarAccion: () => setSeleccion(null),
    aEliminar: vigente?.accion === "puedeEliminar" ? actual ?? null : null,
    aReactivar: vigente?.accion === "puedeReactivar" ? actual ?? null : null,
    aCorregir: vigente?.accion === "puedeCorregir" ? vigente.fila : null,
  };
}
