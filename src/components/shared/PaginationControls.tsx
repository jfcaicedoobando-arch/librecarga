/**
 * Controles de paginación — patrón único para TODOS los listados del ERP.
 *
 * Layout (izquierda → derecha):
 *   [Página X de Y · rango "1–20 de 134"]  ...  [« Anterior  Siguiente »]
 *
 * Se usa automáticamente desde `DataTable` (prop `pagination`). Ningún
 * listado debe construir sus propios botones de Anterior/Siguiente: la
 * prueba de arquitectura `pagination-pattern.test.ts` lo verifica.
 */
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";

interface PaginationControlsProps {
  /** Página actual, base 0. */
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  pageSize?: number;
  onPageSizeChange?: (size: number) => void;
  pageSizeOptions?: number[];
  pageSizeLabels?: Record<number, string>;
  /** Total de registros; si se pasa, muestra el rango "1–20 de 134". */
  total?: number;
  /**
   * VB-23: si es `true` y todo cabe en una sola página (total ≤ pageSize),
   * no se renderiza nada — los botones Anterior/Siguiente serían ruido visual.
   * Por defecto `false` para no cambiar el comportamiento de listados existentes.
   */
  hideWhenSinglePage?: boolean;
}

const DEFAULT_OPTIONS = [10, 20, 50];

/**
 * Contador de resultados en español natural (v13.823.336). Antes podía leerse
 * "0 de 1" cuando no había tamaño de página: el rango sólo se muestra si existe.
 */
function textoResultados(total: number, desde: number, hasta: number): string {
  if (total === 0) return "Sin resultados";
  if (total === 1) return "1 registro";
  if (desde > 0) return `${desde}–${hasta} de ${total} registros`;
  return `${total} registros`;
}

export default function PaginationControls({
  page, totalPages, onPageChange,
  pageSize, onPageSizeChange, pageSizeOptions = DEFAULT_OPTIONS,
  pageSizeLabels, total, hideWhenSinglePage = false,
}: PaginationControlsProps) {
  if (totalPages <= 1 && (hideWhenSinglePage || !onPageSizeChange)) return null;

  const ultima = Math.max(totalPages, 1) - 1;
  const enPrimera = page <= 0;
  const enUltima = page >= ultima;
  const desde = total && total > 0 && pageSize ? page * pageSize + 1 : 0;
  const hasta = total && pageSize ? Math.min((page + 1) * pageSize, total) : 0;

  return (
    <nav aria-label="Paginación" className="flex flex-wrap items-center justify-between gap-3 p-4 border-t bg-muted/30">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-body text-muted-foreground tabular-nums">
          Página {page + 1} de {Math.max(totalPages, 1)}
        </span>
        {typeof total === "number" && (
          // v13.823.336: contadores en español natural. Antes podía leerse
          // "0 de 1" cuando faltaba el tamaño de página; ahora el rango sólo
          // aparece si es real y hay más de un registro.
          <span className="text-body text-muted-foreground tabular-nums">
            · {textoResultados(total, desde, hasta)}
          </span>
        )}

        {onPageSizeChange && pageSize && (
          <div className="flex items-center gap-1.5">
            <span className="text-body text-muted-foreground">|</span>
            <Select
              value={String(pageSize)}
              onValueChange={(v) => onPageSizeChange(Number(v))}
            >
              <SelectTrigger
                aria-label="Registros por página"
                className="min-h-11 h-11 md:min-h-9 md:h-9 w-[110px] text-body-sm"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {pageSizeOptions.map((s) => (
                  <SelectItem key={s} value={String(s)}>
                    {pageSizeLabels?.[s] ?? `${s} / pág`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline" size="sm" className="h-11 w-11 md:h-9 md:w-9 p-0"
          aria-label="Primera página"
          disabled={enPrimera} onClick={() => onPageChange(0)}
        >
          «
        </Button>
        <Button variant="outline" size="sm" className="h-11 md:h-9" disabled={enPrimera} onClick={() => onPageChange(page - 1)}>
          Anterior
        </Button>
        <Button variant="outline" size="sm" className="h-11 md:h-9" disabled={enUltima} onClick={() => onPageChange(page + 1)}>
          Siguiente
        </Button>
        <Button
          variant="outline" size="sm" className="h-11 w-11 md:h-9 md:w-9 p-0"
          aria-label="Última página"
          disabled={enUltima} onClick={() => onPageChange(ultima)}
        >
          »
        </Button>
      </div>
    </nav>
  );
}
