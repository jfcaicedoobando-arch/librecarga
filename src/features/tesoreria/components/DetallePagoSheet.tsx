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
import { correspondeDetalle, type DestinoLote } from "../domain/enlaceLote";
import type { RefPago, PagoDetalle } from "@/features/tesoreria/domain/pagoDetalle";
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
  enlace?: DestinoLote | null;
  onOpenChange: (open: boolean) => void;
}

export function DetallePagoSheet({ ref_pago, onOpenChange, desdeAuxiliar, enlace }: Props) {
  if (ref_pago?.tipo === "traspaso") return <DetalleTraspasoSheet referencia={ref_pago} onOpenChange={onOpenChange} />;
  return <DetallePagoConvencional enlace={enlace} desdeAuxiliar={desdeAuxiliar} ref_pago={ref_pago} onOpenChange={onOpenChange} />;
}

function DetallePagoConvencional({ ref_pago, onOpenChange, desdeAuxiliar, enlace }: Props) {
  const { data: detalle, isLoading, isError, error, refetch } = usePagoDetalle(ref_pago);
  const invalido = enlace && detalle && !correspondeDetalle(enlace, detalle);
  const data = invalido || isError ? null : detalle;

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

          {invalido && <p role="alert">No se pudo verificar el lote para esta cuenta y fecha.</p>}
          {isError ? (
            <Alert variant="destructive">
              <AlertCircle className="size-4" aria-hidden />
              <AlertDescription className="space-y-2">
                <p>{enlace ? "No se pudo comprobar el lote." : getErrorMessage(error)}</p>
                <Button size="sm" variant="outline" className="min-h-11 focus-visible:ring-2 md:min-h-0" onClick={() => void refetch()}>
                  Reintentar
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}

          {data ? (
            <DatosPago data={data} onOpenChange={onOpenChange} desdeAuxiliar={desdeAuxiliar} enlace={enlace} />
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function DatosPago({ data, onOpenChange, desdeAuxiliar, enlace }: Omit<Props, "ref_pago"> & { data: PagoDetalle }) {
  return <>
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

    {data.tipo === "lote_cobro" && <RevisionLote lote={data.pago.id} soloConsulta={!!enlace} enlace={enlace} />}
    {data.tipo === "cobro" && !data.pago.lote_id && !data.pago.es_ajuste && (
      <CorregirCuentaCobro detalle={data} />
    )}

    {data.tipo === "devolucion_anticipo" ? (
      <p className="text-body-sm text-muted-foreground">Devolución recibida del proveedor. La salida original del anticipo se conserva en su fecha.</p>
    ) : <BloqueAplicaciones aplicaciones={data.aplicaciones} />}
  </>;
}
