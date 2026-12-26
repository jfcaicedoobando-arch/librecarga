import { AlertTriangle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export interface DialogAceptarCotizacionProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onConfirmar: () => void;
  enviando: boolean;
  cargandoMoneda: boolean;
  monedaNoVerificada?: boolean;
  onReintentarMoneda?: () => void;
  tieneOportunidad: boolean;
  hayChoqueMoneda: boolean;
  monedaCotizacion: string | null;
  monedaOportunidad: string | null;
}

export function DialogAceptarCotizacion({
  open, onOpenChange, onConfirmar, enviando, cargandoMoneda, monedaNoVerificada, onReintentarMoneda,
  tieneOportunidad, hayChoqueMoneda, monedaCotizacion, monedaOportunidad,
}: DialogAceptarCotizacionProps) {
  return (
    <AlertDialog open={open} onOpenChange={(v) => { if (!enviando) onOpenChange(v); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>¿Aceptar esta cotización?</AlertDialogTitle>
          <AlertDialogDescription>
            {tieneOportunidad
              ? "La cotización quedará como Aceptada y la oportunidad se cerrará como Ganada, con el monto de esta cotización y la fecha de hoy."
              : "La cotización quedará como Aceptada."}
            {" Si se genera un embarque automáticamente, quedará en borrador hasta que Operaciones lo revise y confirme. Si no se genera, un usuario autorizado podrá crearlo desde esta cotización."}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {cargandoMoneda && <p role="status" className="text-body-sm">Comprobando la moneda de la oportunidad…</p>}
        {monedaNoVerificada && (
          <Alert variant="destructive" role="alert">
            <AlertTriangle className="size-4" aria-hidden />
            <AlertDescription className="space-y-2">
              <p>No pudimos comprobar la moneda de la oportunidad.</p>
              <Button type="button" size="sm" variant="outline" disabled={enviando || cargandoMoneda} onClick={onReintentarMoneda}>Reintentar</Button>
            </AlertDescription>
          </Alert>
        )}
        {hayChoqueMoneda && (
          <Alert variant="warning">
            <AlertTriangle className="size-4" aria-hidden />
            <AlertDescription>
              La cotización está en <strong>{monedaCotizacion}</strong> y la oportunidad
              en <strong>{monedaOportunidad}</strong>. Revisa la moneda y los importes en CRM antes de aceptar.
            </AlertDescription>
          </Alert>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={enviando}>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            disabled={enviando || cargandoMoneda || monedaNoVerificada || hayChoqueMoneda}
            onClick={(e) => {
              e.preventDefault();
              onConfirmar();
            }}
          >
            {enviando ? "Procesando…" : "Aceptar cotización"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
