/**
 * Sheet lateral reutilizable para filtros en móvil (`<md`).
 *
 * Patrón consistente con `CotizacionesMobileFilters` ya en producción:
 * - Search visible siempre fuera del Sheet (acceso rápido).
 * - Botón "Filtros" con badge de conteo de filtros activos.
 * - Footer sticky con "Limpiar / Aplicar" y respeto a safe-area-inset-bottom.
 *
 * Cada página inyecta sus propios selects como `children`. Sin lógica.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { Filter, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { mobileFilterSheet } from "@/components/shared/utils/dialogTokens";
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger, SheetFooter,
} from "@/components/ui/sheet";

export interface MobileFiltersSheetProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title?: string;
  activeCount: number;
  /** Conteo del borrador abierto; el badge conserva el conteo aplicado. */
  selectionCount?: number;
  onClearAll: () => void;
  /** Commits a caller-owned draft; dismissal never invokes this callback. */
  onApply?: () => void;
  /** Trigger button label, default "Filtros". */
  triggerLabel?: string;
  /**
   * v13.823.341 — selección temporal: al abrir se toma una foto de los filtros
   * y si el panel se cierra sin pulsar "Aplicar" (X, Esc o clic fuera) se
   * restaura. Sólo "Aplicar" persiste la selección.
   */
  snapshot?: () => unknown;
  restore?: (foto: unknown) => void;
  /** Selects / inputs renderizados dentro del Sheet. */
  children: ReactNode;
}

export function MobileFiltersSheet({
  open,
  onOpenChange,
  title = "Filtros",
  activeCount,
  selectionCount = activeCount,
  onClearAll,
  onApply,
  triggerLabel = "Filtros",
  snapshot,
  restore,
  children,
}: MobileFiltersSheetProps) {
  const fotoRef = useRef<unknown>(undefined);
  const aplicadoRef = useRef(false);
  // `snapshot` se recrea en cada render; guardarlo en un ref evita volver a
  // fotografiar los filtros mientras el panel sigue abierto.
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  useEffect(() => {
    if (!open) return;
    fotoRef.current = snapshotRef.current?.();
    aplicadoRef.current = false;
  }, [open]);

  const handleOpenChange = (v: boolean) => {
    if (!v && !aplicadoRef.current && restore && fotoRef.current !== undefined) {
      restore(fotoRef.current);
    }
    onOpenChange(v);
  };

  /** Limpiar modifica sólo la selección abierta; Aplicar es la confirmación. */
  const limpiar = () => {
    onClearAll();
  };

  const aplicar = () => {
    onApply?.();
    aplicadoRef.current = true;
    onOpenChange(false);
  };

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger asChild>
        <Button variant="outline" className="shrink-0 gap-2">
          <Filter className="h-4 w-4" aria-hidden="true" />
          <span>{triggerLabel}</span>
          {activeCount > 0 && (
            <Badge variant="secondary" className="h-5 min-w-5 px-1.5 text-label tabular-nums">
              {activeCount}
            </Badge>
          )}
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className={mobileFilterSheet}>
        <SheetHeader className="p-4 border-b">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription className="sr-only">
            Ajusta los filtros del listado y pulsa Aplicar para actualizar los resultados.
          </SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-4">
          {children}
        </div>
        <SheetFooter className="p-4 border-t flex-row flex-wrap gap-2 sm:flex-row sm:justify-between pb-[max(env(safe-area-inset-bottom),1rem)]">
          <Button
            variant="ghost"
            onClick={limpiar}
            disabled={selectionCount === 0}
            className="gap-2"
          >
            <X className="h-4 w-4" aria-hidden="true" /> Limpiar
          </Button>
          <div className="ml-auto flex gap-2">
            {onApply && (
              <Button variant="outline" onClick={() => handleOpenChange(false)}>Cancelar</Button>
            )}
            <Button onClick={aplicar}>Aplicar</Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
