/** Bandera «Pendiente de handover» en tarjetas de oportunidad (amarilla / verde). */
import { hoyMx } from "@/lib/date/mx";
import { formatFechaDia } from "@/lib/formatters/dates";
import { cn } from "@/lib/utils";
import { colorBanderaHandover } from "@/features/cotizacion/domain/handoverProgramado";
import { useHandoversPendientes } from "@/features/cotizacion/hooks/useHandoverProgramado";

export function EtiquetaHandoverPendiente({ oportunidadId }: { oportunidadId: string }) {
  const { data } = useHandoversPendientes();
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
      {color === "verde" ? "Listo para handover" : "Pendiente de handover"} · {formatFechaDia(p.fechaEstimada)}
    </span>
  );
}
