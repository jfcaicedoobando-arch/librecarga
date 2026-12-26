/**
 * P2-6.5 — Aviso cuando el estado calculado por fechas (ETD/ETA/llegada real)
 * difiere del estado operativo guardado en el embarque.
 *
 * El header muestra el estado calculado, así que el usuario veía "En Tránsito"
 * mientras la base seguía en "Confirmado" sin ninguna explicación. Este chip
 * hace visible la diferencia y de dónde viene.
 */
import { Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { hayDivergenciaEstado } from "./estadoDivergente";

interface Props {
  /** Estado calculado a partir de las fechas (el que se muestra). */
  estadoVisual: string;
  /** Estado operativo guardado en el embarque. */
  estadoGuardado: string;
}

export function EstadoDivergenteHint({ estadoVisual, estadoGuardado }: Props) {
  if (!hayDivergenciaEstado(estadoVisual, estadoGuardado)) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 px-2 py-0.5 text-body-sm text-muted-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="El estado mostrado se calculó con las fechas del embarque"
        >
          <Info className="h-3 w-3" aria-hidden />
          Calculado por fechas
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">
        Se muestra <strong>{estadoVisual}</strong> porque así lo indican las fechas (ETD / ETA /
        llegada real). El estado operativo registrado es <strong>{estadoGuardado}</strong> y se
        sincroniza al avanzar el embarque.
      </TooltipContent>
    </Tooltip>
  );
}
