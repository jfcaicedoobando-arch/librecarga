/**
 * Shell reutilizable para los filtros mobile del portal / listados.
 *
 * Encapsula el patrón repetido: `<Input search>` + botón `Filtros` con badge de
 * conteo activo + `<Sheet>` lateral con header/body/footer y acciones Limpiar/Listo.
 * Los campos concretos van como `children`.
 *
 * DRY Lote 8b — reemplaza el markup duplicado en:
 *   - PortalFacturasMobileFilters
 *   - PortalEmbarquesMobileFilters
 *   - PortalCotizacionesMobileFilters
 */
import { useState, type ReactNode } from "react";
import { Filter, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import SearchInput from "@/components/shared/SearchInput";
import { mobileFilterSheet } from "@/components/shared/utils/dialogTokens";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetTrigger, SheetFooter,
} from "@/components/ui/sheet";

interface PortalFilterSheetProps {
  search: string;
  onSearchChange: (v: string) => void;
  searchPlaceholder?: string;
  title: string;
  activeCount: number;
  onClear: () => void;
  children: ReactNode;
}

export function PortalFilterSheet({
  search,
  onSearchChange,
  searchPlaceholder = "Buscar…",
  title,
  activeCount,
  onClear,
  children,
}: PortalFilterSheetProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex gap-2 sm:hidden">
      <SearchInput
        aria-label={searchPlaceholder}
        placeholder={searchPlaceholder}
        value={search}
        onChange={onSearchChange}
        className="flex-1"
      />
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="outline" className="shrink-0 gap-2">
            <Filter className="h-4 w-4" />
            Filtros
            {activeCount > 0 && (
              <Badge variant="secondary" className="h-5 min-w-5 px-1.5 text-label">
                {activeCount}
              </Badge>
            )}
          </Button>
        </SheetTrigger>
        <SheetContent side="right" className={mobileFilterSheet}>
          <SheetHeader className="p-4 border-b">
            <SheetTitle>{title}</SheetTitle>
            <SheetDescription>Los filtros se aplican al seleccionarlos.</SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-4">{children}</div>
          <SheetFooter className="p-4 pb-[max(env(safe-area-inset-bottom),1rem)] border-t flex-row gap-2 sm:flex-row sm:justify-between">
            <Button variant="ghost" onClick={onClear} disabled={activeCount === 0} className="gap-2">
              <X className="h-4 w-4" /> Limpiar
            </Button>
            <Button onClick={() => setOpen(false)}>Listo</Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  );
}
