/**
 * Hint bajo el input de Tipo de cambio, indicando el origen del valor.
 * Extraído para respetar Power-of-10 (≤200 líneas por archivo).
 */
import { formatFechaIsoEstricta } from "@/features/cxp/hooks/useTcDofPorFecha";
import type { TcOrigen } from "@/features/cxp/types";

export function TcOrigenHint({ origen, fechaAplicada }: { origen: TcOrigen; fechaAplicada?: string }) {
  if (origen === "vacio") return null;
  const fecha = formatFechaIsoEstricta(fechaAplicada);
  const text =
    origen === "dof"
      ? fecha ? `Publicación DOF del ${fecha}` : "Referencia del catálogo de tipos de cambio"
      : origen === "cfdi"
        ? "Del CFDI del proveedor"
        : "Capturado manualmente";
  return <p className="text-label text-muted-foreground">{text}</p>;
}
