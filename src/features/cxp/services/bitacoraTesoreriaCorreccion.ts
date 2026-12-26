import { formatFechaDia } from "@/lib/formatters";

function texto(detalles: Record<string, unknown>, clave: string) {
  const valor = detalles[clave];
  return typeof valor === "string" ? valor.trim() : "";
}

export function resumenCorreccionPago(detalles: Record<string, unknown>, cuentas: ReadonlyMap<string, string>) {
  const anterior = texto(detalles, "anterior");
  const nueva = texto(detalles, "nueva");
  const fechaAnterior = texto(detalles, "fecha_anterior");
  const fecha = texto(detalles, "fecha");
  return {
    cuenta: anterior && nueva && anterior !== nueva
      ? `${cuentas.get(anterior) ?? "Cuenta anterior"} → ${cuentas.get(nueva) ?? "Cuenta nueva"}` : "",
    fecha: fechaAnterior && fecha && fechaAnterior !== fecha
      ? `${formatFechaDia(fechaAnterior)} → ${formatFechaDia(fecha)}` : "",
    motivo: texto(detalles, "motivo"),
  };
}

export function usuarioEventoPago(email: string, id?: string | null) {
  return email || (id ? `Usuario ${id.slice(0, 8)}` : "Usuario no disponible");
}
