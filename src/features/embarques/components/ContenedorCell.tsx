import { Badge } from "@/components/ui/badge";
import { Hint } from "@/components/shared/Hint";
import {
  Tooltip, TooltipContent, TooltipTrigger, TooltipProvider,
} from "@/components/ui/tooltip";
import type { EmbarqueListadoRow } from "../types/embarque";
import { derivarEstadoContenedor } from "@/features/embarques/utils/estadoContenedorCell";
import { PLACEHOLDER_VACIO } from "@/lib/formatters";

export interface ContenedorInfo { count: number; primero: string; incompletos?: number }

interface ContenedorCellProps {
  embarque: EmbarqueListadoRow;
  info?: ContenedorInfo;
}

/**
 * Celda de la columna "Contenedores" en la tabla de embarques.
 * Extraída de `embarqueColumns.tsx` para mantener el archivo padre bajo el
 * límite de 200 líneas (Power of 10).
 */
export function ContenedorCell({ embarque: e, info }: ContenedorCellProps) {
  const { count, primero, pendientes, pendientesTitle, esLcl } = derivarEstadoContenedor(e, info);
  const mostrarLcl = esLcl && !primero;
  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap">
      <Hint label={primero || (mostrarLcl ? "LCL · sin contenedor asignado" : "")}>
        <span className="truncate max-w-[80px]">
          {/* VB-30: placeholder vacío unificado (em dash) para LCL y resto. */}
          {primero || PLACEHOLDER_VACIO}
        </span>
      </Hint>
      {mostrarLcl && (
        <Hint label="LCL · sin contenedor asignado">
          <Badge variant="secondary" className="text-label px-1.5 py-0 h-4">LCL</Badge>
        </Hint>
      )}
      {count > 1 && (
        <Hint label={`${count} contenedores en este embarque`}>
          <Badge variant="secondary" className="text-label px-1.5 py-0 h-4">+{count - 1}</Badge>
        </Hint>
      )}
      {pendientes && (
        <TooltipProvider delayDuration={200}>
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge tabIndex={0} variant="outline" className="text-label px-1.5 py-0 h-4 border-warning text-warning focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">Datos pendientes</Badge>
            </TooltipTrigger>
            <TooltipContent>
              <p className="text-body-sm">{pendientesTitle}</p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}
    </span>
  );
}
