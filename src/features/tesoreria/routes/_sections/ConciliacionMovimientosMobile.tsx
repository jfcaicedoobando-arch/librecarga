import type { VinculoPdfMovimiento } from "../../hooks/useVinculosPdfPorMovimiento";
import { useRef } from "react";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { MoneyCell } from "@/components/shared/MoneyCell";
import { EstadoVinculoMovimiento } from "../../components/EstadoVinculoMovimiento";
import { BotonVerPago } from "@/features/tesoreria/components/BotonVerPago";
import { PanelConciliacionMovimiento } from "@/features/tesoreria/components/PanelConciliacionMovimiento";
import { formatCurrency, formatDate } from "@/lib/formatters";
import type { MovimientoBBVA } from "@/features/tesoreria/services";
import type { RefPago } from "@/features/tesoreria/domain/pagoDetalle";
import { limpiarConceptoBancario } from "@/features/tesoreria/domain/conceptoBancario";
import type { crearMovimientoColumns } from "./movimientoColumns";

interface Props {
  columns: ReturnType<typeof crearMovimientoColumns>;
  movimientos: MovimientoBBVA[];
  vinculos?: ReadonlyMap<string, VinculoPdfMovimiento>;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  seleccionado: MovimientoBBVA | null;
  onSeleccionar: (movimiento: MovimientoBBVA) => void;
  onCerrar: () => void;
  onVerPago: (pago: RefPago) => void;
  moneda: string;
  alias?: string;
  mensajeVacio: string;
}

export function ConciliacionMovimientosMobile({ columns, movimientos, vinculos, isLoading, isError, onRetry, seleccionado,
  onSeleccionar, onCerrar, onVerPago, moneda, alias, mensajeVacio }: Props) {
  const filaActiva = useRef<HTMLButtonElement>(null);
  const listaMovimientos = useRef<HTMLParagraphElement>(null);

  return (
    <div className="space-y-1">
      <p ref={listaMovimientos} tabIndex={-1} className="px-1 text-body-sm text-muted-foreground">
        {movimientos.length} {movimientos.length === 1 ? "movimiento" : "movimientos"} · {alias}
      </p>
      <ResponsiveDataTable columns={columns} data={movimientos} rowKey={(m) => m.id}
        isLoading={isLoading} isError={isError} onRetry={onRetry} emptyMessage={mensajeVacio}
        mobileCard={(m) => (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-body-sm text-muted-foreground">{formatDate(m.fecha)}</span>
              <EstadoVinculoMovimiento pagos movimiento={m} vinculo={vinculos?.get(m.id)} />
            </div>
            <p className="break-words font-medium">{limpiarConceptoBancario(m.concepto)}</p>
            {m.referencia && <p className="break-words text-body-sm text-muted-foreground">Ref. {m.referencia}</p>}
            <MoneyCell label={Number(m.cargo) > 0 ? "Cargo" : "Abono"}
              value={formatCurrency(Number(m.cargo) || Number(m.abono), moneda)} />
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" className="min-h-11" onClick={(event) => {
                filaActiva.current = event.currentTarget;
                onSeleccionar(m);
              }}>Ver movimiento</Button>
              <BotonVerPago movimiento={m} onVerPago={onVerPago} />
            </div>
          </div>
        )}
      />
      <Sheet open={!!seleccionado} onOpenChange={(open) => { if (!open) onCerrar(); }}>
        <SheetContent side="right" className="w-full overflow-y-auto overscroll-contain sm:max-w-lg" onCloseAutoFocus={(event) => {
          event.preventDefault();
          const destino = filaActiva.current?.isConnected ? filaActiva.current : listaMovimientos.current;
          destino?.focus();
        }}>
          <SheetHeader className="mb-4">
            <SheetTitle>Detalle del movimiento</SheetTitle>
            <SheetDescription>Movimiento bancario y su conciliación.</SheetDescription>
          </SheetHeader>
          {seleccionado && <PanelConciliacionMovimiento key={seleccionado.id}
            movimiento={seleccionado} vinculo={vinculos?.get(seleccionado.id)} onClose={onCerrar} moneda={moneda} />}
        </SheetContent>
      </Sheet>
    </div>
  );
}
