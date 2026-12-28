/**
 * Panel lateral "Detalle del pago".
 *
 * Responde dos preguntas del contador: ¿a qué movimiento bancario quedó
 * amarrado este pago? y ¿a qué factura(s) se aplicó? Se abre desde
 * Tesorería → Pagos y desde el panel de Conciliación bancaria.
 */
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { AlertCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { CardSkeleton } from "@/components/shared/skeletons";
import { Button } from "@/components/ui/button";
import { usePagoDetalle } from "@/features/tesoreria/hooks/usePagoDetalle";
import type { RefPago } from "@/features/tesoreria/domain/pagoDetalle";
import { getErrorMessage } from "@/lib/errors";
import {
  BloqueMovimiento,
  BloquePago,
} from "./DetallePagoSheet.parts";
import { RevisionLote } from "./RevisionLote";
import { CorregirCuentaCobro } from "./CorregirCuentaCobro";
import { cobroDeDetalle } from "../domain/cobroVigente";
import { BloqueAplicaciones } from "./DetallePagoAplicaciones";
import { DetalleTraspasoSheet } from "./DetalleTraspasoSheet";

interface Props {
  /** Pago a mostrar; `null` cierra el panel. */
  ref_pago: RefPago | null;
  desdeAuxiliar?: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DetallePagoSheet({ ref_pago, onOpenChange, desdeAuxiliar }: Props) {
  if (ref_pago?.tipo === "traspaso") return <DetalleTraspasoSheet referencia={ref_pago} onOpenChange={onOpenChange} />;
  return <DetallePagoConvencional desdeAuxiliar={desdeAuxiliar} ref_pago={ref_pago} onOpenChange={onOpenChange} />;
}

function DetallePagoConvencional({ ref_pago, onOpenChange, desdeAuxiliar }: Props) {
  const { data, isLoading, isError, error, refetch } = usePagoDetalle(ref_pago);

  return (
    <Sheet open={!!ref_pago} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto overscroll-contain sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{data?.pago.es_ajuste ? "Detalle del ajuste" : "Detalle del pago"}</SheetTitle>
          <SheetDescription className="sr-only">
            {data?.pago.es_ajuste
              ? "Ajuste no monetario y aplicaciones a facturas."
              : "Datos del pago, aplicaciones a facturas y conciliación bancaria."}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-5">
          {isLoading ? <CardSkeleton lines={5} /> : null}

          {isError ? (
            <Alert variant="destructive">
              <AlertCircle className="size-4" aria-hidden />
              <AlertDescription className="space-y-2">
                <p>{getErrorMessage(error)}</p>
                <Button size="sm" variant="outline" className="min-h-11 focus-visible:ring-2 md:min-h-0" onClick={() => void refetch()}>
                  Reintentar
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}

          {data ? (
            <>
              <BloquePago pago={data.pago} />
              <BloqueMovimiento
                cerrar={() => onOpenChange(false)}
                volverAlAuxiliar={desdeAuxiliar ? () => onOpenChange(false) : undefined}
                movimiento={data.movimiento}
                cobro={cobroDeDetalle(data)}
                cuentaId={data.movimiento?.cuenta_bancaria_id ?? data.pago.cuenta_bancaria_id}
                monedaCuentaPago={data.pago.moneda}
                cuentaBancariaPagoId={data.pago.cuenta_bancaria_id}
                metodoPago={data.pago.metodo_pago}
                esAjuste={data.pago.es_ajuste}
              />

              {data.tipo === "lote_cobro" && <RevisionLote lote={data.pago.id} />}
              {data.tipo === "cobro" && !data.pago.lote_id && !data.pago.es_ajuste && (
                <CorregirCuentaCobro detalle={data} />
              )}

              {data.tipo === "devolucion_anticipo" ? (
                <p className="text-body-sm text-muted-foreground">Devolución recibida del proveedor. La salida original del anticipo se conserva en su fecha.</p>
              ) : <BloqueAplicaciones aplicaciones={data.aplicaciones} />}
            </>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
