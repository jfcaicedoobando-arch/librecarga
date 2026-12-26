/**
 * Paso 2 — Cancelar el complemento de pago (REP) del pago recibido.
 * El pago sólo puede moverse a otra factura cuando su REP está cancelado.
 */
import { Ban, CheckCircle2, Clock3, RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { formatCurrency, formatFechaEs } from "@/lib/formatters";
import {
  AVISO_REP_EN_VERIFICACION,
  repsEnVerificacion,
  tieneRepVivo,
  type PagoRefacturacion,
} from "@/features/facturacion/domain/refacturacionPasos";

interface Props {
  pagos: PagoRefacturacion[];
  cargando: boolean;
  cancelandoId: string | null;
  onCancelarRep: (pagoId: string) => void;
  /** Refresco manual del estatus de cancelación ante el SAT. */
  onConsultarRep?: (pagoId: string) => void;
  consultando?: boolean;
  puedeOperar?: boolean;
}

export function PasoCancelarRep({
  pagos, cargando, cancelandoId, onCancelarRep, onConsultarRep, consultando = false, puedeOperar = true,
}: Props) {
  const conRep = pagos.filter((p) => p.uuid_rep);
  const enVerificacion = repsEnVerificacion(pagos).length > 0;

  return (
    <FormDialogSection
      title="Complementos de pago (REP)"
      description="El SAT exige cancelar el REP antes de cancelar la factura que lo originó."
      flat
    >
      {cargando && <p className="text-body text-muted-foreground">Consultando pagos…</p>}

      {!cargando && conRep.length === 0 && (
        <div className="rounded-md border border-success/30 bg-success/5 p-3 text-body flex items-start gap-2">
          <CheckCircle2 className="size-4 text-success mt-0.5" />
          <span>
            El pago recibido no tiene complemento de pago timbrado. Puedes continuar.
          </span>
        </div>
      )}

      {enVerificacion && (
        <div className="rounded-md border border-warning/30 bg-warning/5 p-3 text-body flex items-start gap-2">
          <Clock3 className="size-4 text-warning mt-0.5 shrink-0" />
          <span>{AVISO_REP_EN_VERIFICACION}</span>
        </div>
      )}

      <ul className="space-y-2">
        {conRep.map((p) => {
          const vivo = tieneRepVivo(p);
          const estadoCancelacion = p.rep_cancellation_status ?? "";
          const verificando = vivo && ["pending", "verifying"].includes(estadoCancelacion);
          const noAceptada = vivo && ["rejected", "expired"].includes(estadoCancelacion);
          return (
            <li
              key={p.id}
              className="rounded-md border p-3 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-body font-medium">
                  {formatCurrency(Number(p.monto), p.moneda)} ·{" "}
                  <span className="text-muted-foreground">{formatFechaEs(p.fecha_pago)}</span>
                </p>
                <p className="text-body-sm text-muted-foreground break-all">
                  REP {p.uuid_rep}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Badge variant={noAceptada ? "destructive" : vivo ? "outline" : "secondary"}>
                  {verificando
                    ? "Cancelación en verificación"
                    : noAceptada
                      ? "Cancelación no aceptada"
                      : vivo ? "REP vigente" : "REP cancelado"}
                </Badge>
                {vivo && onConsultarRep && (
                  <Button
                    size="sm"
                    variant="outline"
                    loading={consultando && cancelandoId === p.id}
                    onClick={() => onConsultarRep(p.id)}
                    aria-label="Actualizar estado del REP ante el SAT"
                  >
                    <RefreshCw className="mr-2 h-3.5 w-3.5" />
                    Actualizar estado
                  </Button>
                )}
                {vivo && !verificando && (
                  <Button
                    size="sm"
                    variant="destructive"
                    loading={cancelandoId === p.id}
                    disabled={!puedeOperar}
                    onClick={() => onCancelarRep(p.id)}
                  >
                    <Ban className="size-4 mr-1" /> Cancelar REP
                  </Button>
                )}
              </div>
              {verificando && (
                <p className="basis-full flex items-start gap-2 text-body-sm text-muted-foreground">
                  <Clock3 className="size-4 shrink-0" />
                  El SAT está verificando la solicitud. El estado se actualizará automáticamente.
                </p>
              )}
              {noAceptada && (
                <p className="basis-full flex items-start gap-2 text-body-sm text-destructive">
                  <TriangleAlert className="size-4 shrink-0" />
                  La solicitud fue rechazada o expiró. Puedes enviarla nuevamente.
                </p>
              )}
            </li>
          );
        })}
      </ul>

      <p className="text-body-sm text-muted-foreground">
        La cancelación del REP usa el motivo SAT 02 (comprobante emitido con errores sin
        relación). El dinero permanece en el banco: sólo se retira el comprobante fiscal.
      </p>
    </FormDialogSection>
  );
}
