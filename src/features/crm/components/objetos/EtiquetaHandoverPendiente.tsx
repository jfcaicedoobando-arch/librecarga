/** Bandera «Pendiente de handover» en tarjetas de oportunidad (amarilla / verde). */
import { useQuery } from "@tanstack/react-query";
import { hoyMx } from "@/lib/date/mx";
import { formatFechaEs } from "@/lib/formatters/dates";
import { cn } from "@/lib/utils";
import { colorBanderaHandover } from "@/features/cotizacion/domain/handoverProgramado";
import { fetchHandoversPendientes, LLAVE_HANDOVER_PENDIENTE } from "@/features/cotizacion/services/handoverProgramado";

export function EtiquetaHandoverPendiente({ oportunidadId }: { oportunidadId: string }) {
  const { data } = useQuery({ queryKey: LLAVE_HANDOVER_PENDIENTE, queryFn: fetchHandoversPendientes, staleTime: 30_000 });
  const p = data?.get(oportunidadId);
  if (!p) return null;
  const color = colorBanderaHandover(p.fechaEstimada, hoyMx());
  return (
    <span
      data-testid="bandera-handover"
      className={cn(
        "inline-flex w-fit items-center rounded-md px-1.5 py-0.5 text-label font-medium",
        color === "verde"
          ? "border-2 border-success bg-success/15 text-success"
          : "border border-warning bg-warning/10 text-warning-foreground",
      )}
    >
      {color === "verde" ? "Listo para handover" : "Pendiente de handover"} · {formatFechaEs(p.fechaEstimada)}
    </span>
  );
}
