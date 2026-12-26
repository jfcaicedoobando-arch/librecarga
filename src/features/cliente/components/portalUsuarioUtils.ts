import { formatDate } from "@/lib/formatters";
import { diffDiasCalendario } from "@/lib/date/dateOnly";

export function diasDesde(fecha: string | null): number | null {
  return fecha ? diffDiasCalendario(fecha, new Date()) : null;
}

export function renderUltimoAcceso(last: string | null): { text: string; muted: boolean } {
  if (!last) return { text: "Nunca", muted: true };
  return { text: formatDate(last, "dd MMM yyyy HH:mm"), muted: (diasDesde(last) ?? 0) > 30 };
}
