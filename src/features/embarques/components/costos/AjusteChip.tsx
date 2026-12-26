/**
 * Chip narrativo del ajuste cotizado→facturado para cada renglón de la tabla
 * de costos directos. Basado en `<ToneBadge>` (lenguaje visual CxP).
 */
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { ToneBadge } from "@/components/shared/ToneBadge";
import type { AjusteDescripcion } from "./ajusteDescripcion";

interface Props {
  descripcion: AjusteDescripcion;
}

export function AjusteChip({ descripcion }: Props) {
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span tabIndex={0} className="cursor-help inline-flex focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring rounded-full">
            <ToneBadge tone={descripcion.tone}>
              <span aria-hidden className="mr-1">{descripcion.icono}</span>
              {descripcion.titulo}
            </ToneBadge>
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs text-body-sm">{descripcion.detalle}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
