import { formatDate, formatFechaHora } from "@/lib/formatters";
import type { EstadoFase, FaseEmbarque } from "@/features/embarques/domain/embarqueFases";

/**
 * Texto de fecha de la fase: real, estimada o pendiente.
 * P2-1: una fase completada sin fecha capturada decía "Pendiente" aunque el
 * nodo se pintaba con check; "Pendiente" queda reservado a fases pendientes.
 */
export function textoFecha(fase: FaseEmbarque): string {
  if (!fase.fecha) return fase.estado === "pendiente" ? "Pendiente" : "Sin fecha registrada";
  const fecha = formatDate(fase.fecha, "dd MMM");
  return fase.estado === "pendiente" ? `est. ${fecha}` : fecha;
}

export function tituloNodo(fase: FaseEmbarque): string {
  if (!fase.fecha) return `${fase.label} — sin fecha`;
  const fechaHora = formatFechaHora(fase.fecha, {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", hour12: false,
  });
  const usuario = fase.usuario ? ` · ${fase.usuario}` : "";
  return `${fase.label} — ${fechaHora}${usuario}`;
}

export function claseConector(siguiente: FaseEmbarque["estado"]): string {
  if (siguiente === "completada") return "bg-accent";
  // Tramo hacia la fase actual: relleno a la mitad para señalar avance parcial.
  if (siguiente === "actual") return "bg-linear-to-r/srgb from-accent to-border";
  return "bg-border";
}

export function estadoFaseSrLabel(estado: EstadoFase): string {
  if (estado === "completada") return "Fase completada";
  if (estado === "actual") return "Fase actual";
  return "Fase pendiente";
}
