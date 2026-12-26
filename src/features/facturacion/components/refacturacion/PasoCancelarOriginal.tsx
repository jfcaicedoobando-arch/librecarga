/**
 * Paso 4 — Cancelar el CFDI original (motivo 01 con sustituta, o 02 si la
 * nueva factura se emitió sin relación).
 */
import { Ban, CheckCircle2, Clock, TriangleAlert } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import {
  AVISO_ORIGINAL_EN_VERIFICACION,
  cancelacionOriginalEnTramite,
  cancelacionOriginalRechazada,
  originalFueraDeCirculacion,
} from "@/features/facturacion/domain/refacturacionPasos";
import type {
  FacturaRefacturacionEstado, RutaFiscalRefacturacion,
} from "@/features/facturacion/services/refacturacion";

interface Props {
  original: FacturaRefacturacionEstado | null;
  rutaFiscal: RutaFiscalRefacturacion;
  cancelando: boolean;
  onCancelar: () => void;
  onRefrescar: () => void;
  puedeOperar?: boolean;
}

export function PasoCancelarOriginal(props: Props) {
  const cancelada = originalFueraDeCirculacion(props.original);
  const enTramite = cancelacionOriginalEnTramite(props.original);
  const rechazada = cancelacionOriginalRechazada(props.original);

  return (
    <FormDialogSection
      title="Cancelación del CFDI original"
      description="Se cancela ante el SAT con el motivo de la ruta elegida en el paso 1."
      flat
    >
      <div className="rounded-md border p-3 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-body font-medium">{props.original?.numero ?? "—"}</p>
          <div className="flex items-center gap-2">
            <Badge variant={cancelada ? "secondary" : "outline"}>
              {props.original?.estado ?? "—"}
            </Badge>
            {enTramite ? <Badge variant="outline">Cancelación en verificación</Badge> : null}
            {rechazada ? <Badge variant="destructive">Cancelación rechazada</Badge> : null}
          </div>
        </div>
        <p className="text-body-sm text-muted-foreground">
          Motivo SAT a usar: <strong>{props.rutaFiscal}</strong>
          {props.rutaFiscal === "01"
            ? " · sustitución (se referencia el UUID de la nueva factura)"
            : " · comprobante emitido con errores sin relación"}
        </p>
      </div>

      {cancelada ? (
        <Alert variant="success" role="status">
          <CheckCircle2 className="h-4 w-4" aria-hidden />
          <AlertDescription>
            La factura original ya está fuera de circulación. Puedes continuar.
          </AlertDescription>
        </Alert>
      ) : enTramite ? (
        <div className="space-y-3">
          <Alert variant="warning" role="status">
            <Clock className="h-4 w-4" aria-hidden />
            <AlertDescription>{AVISO_ORIGINAL_EN_VERIFICACION}</AlertDescription>
          </Alert>
          <Button variant="outline" onClick={props.onRefrescar}>Actualizar estado</Button>
        </div>
      ) : (
        <div className="space-y-3">
          <Alert variant="warning">
            <TriangleAlert className="h-4 w-4" aria-hidden />
            <AlertDescription className="text-body-sm">
              {rechazada
                ? "El SAT no aceptó la cancelación del CFDI original: vuelve a solicitarla para continuar."
                : "Si el CFDI supera $1,000 MXN, el SAT puede tardar hasta 72 h en aceptar la cancelación (regla 2.7.1.34). El sistema da seguimiento automático y podrás continuar en cuanto la solicitud quede registrada."}
            </AlertDescription>
          </Alert>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="destructive"
              onClick={props.onCancelar}
              loading={props.cancelando}
              disabled={props.puedeOperar === false}
            >
              <Ban className="h-4 w-4 mr-1" /> Cancelar factura original
            </Button>
            <Button variant="outline" onClick={props.onRefrescar}>Actualizar estado</Button>
          </div>
        </div>
      )}
    </FormDialogSection>
  );
}
