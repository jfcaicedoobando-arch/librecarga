/**
 * Card "Cierre de periodo contable" (Ola 3).
 *
 * Guarda `contabilidad.cierre_periodo_fecha` vía la RPC
 * `actualizar_cierre_periodo` (Defecto 4): permite avanzar el cierre
 * libremente, pero exige un motivo (≥10 caracteres) para retroceder o vaciar
 * un cierre existente, y deja bitácora siempre.
 */
import { useEffect, useRef, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/shared/FormField";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { formatDate } from "@/lib/formatters";
import { Lock, Save, Unlock } from "lucide-react";
import { useConfiguracion, useConfigValue } from "@/features/configuracion/hooks/useConfiguracion";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { useActualizarCierrePeriodo } from "@/features/configuracion/hooks/useActualizarCierrePeriodo";
import { CierrePeriodoMotivoField, MOTIVO_MIN_LARGO } from "./CierrePeriodoMotivoField";

const CATEGORIA = "contabilidad";
const CLAVE = "cierre_periodo_fecha";

function getCierreCopy(guardada: string, fecha: string, fechaInvalida: boolean) {
  const esReapertura = Boolean(guardada && !fecha && !fechaInvalida);
  const labelBoton = esReapertura
    ? "Confirmar reapertura"
    : guardada && fecha !== guardada
      ? "Actualizar fecha de cierre"
      : "Guardar cierre";
  return {
    esReapertura,
    labelBoton,
    dialogTitle: esReapertura ? "Confirmar reapertura de periodo" : "Confirmar cierre de periodo",
    dialogDescription: esReapertura
      ? "Se reabrirán todos los periodos contables cerrados y quedará registrado en bitácora."
      : `El periodo contable quedará cerrado hasta el ${formatDate(fecha, "dd/MM/yyyy")}.`,
    dialogConfirm: esReapertura ? "Reabrir periodo" : "Confirmar cierre",
  };
}

export default function CierrePeriodoCard() {
  const { isSuccess } = useConfiguracion();
  const guardada = useConfigValue<string>(CATEGORIA, CLAVE, "");
  const { organizationId } = useOrgActiva();
  const { canEmitirFactura } = usePermissions();

  const [fecha, setFecha] = useState<string>("");
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [motivoError, setMotivoError] = useState<string | undefined>();
  const [inicializado, setInicializado] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const prevOrgRef = useRef(organizationId);

  useEffect(() => {
    if (prevOrgRef.current !== organizationId) {
      prevOrgRef.current = organizationId;
      setFecha("");
      setMotivo("");
      setMotivoError(undefined);
      setInicializado(false);
      return;
    }
    if (!isSuccess || inicializado) return;
    setFecha(typeof guardada === "string" ? guardada : "");
    setInicializado(true);
  }, [organizationId, isSuccess, guardada, inicializado]);

  const esRetroceso = (nuevaFecha: string): boolean =>
    !!guardada && (!nuevaFecha || nuevaFecha < guardada);

  const mutation = useActualizarCierrePeriodo({
    organizationId,
    motivo,
    onExito: () => {
      setMotivo("");
      setMotivoError(undefined);
      setConfirmOpen(false);
    },
  });

  const guardar = (valor: string) => {
    if (mutation.isPending) return;
    if (esRetroceso(valor)) {
      const motivoLimpio = motivo.trim();
      if (motivoLimpio.length < MOTIVO_MIN_LARGO) {
        setMotivoError(`Captura un motivo de al menos ${MOTIVO_MIN_LARGO} caracteres.`);
        return;
      }
    }
    setMotivoError(undefined);
    setConfirmOpen(true);
  };

  const confirmarGuardar = () => {
    if (mutation.isPending) return;
    mutation.mutate(fecha);
  };

  const mostrarMotivo = esRetroceso(fecha);
  const copy = getCierreCopy(guardada, fecha, fechaInvalida);

  if (!canEmitirFactura) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          Cierre de periodo contable
        </CardTitle>
        <CardDescription>
          Fija la fecha hasta la cual la contabilidad está cerrada. Nadie podrá registrar
          ni mover facturas, pagos o notas de crédito con fecha igual o anterior a ese día.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {guardada ? (
          <Alert>
            <AlertDescription>
              El periodo está cerrado hasta el <strong>{formatDate(guardada, "dd/MM/yyyy")}</strong>. Los
              documentos con fecha posterior siguen editándose con normalidad.
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="max-w-xs">
          <FormField
            label="Cerrado hasta"
            hint="Vaciar el campo prepara la reapertura de todos los periodos; confirma el cambio para aplicarlo."
          >
            <DatePickerMx value={fecha} onChange={setFecha} onInvalidChange={setFechaInvalida} title="Cerrado hasta" />
          </FormField>
        </div>

        {mostrarMotivo ? (
          <CierrePeriodoMotivoField motivo={motivo} onChange={setMotivo} error={motivoError} />
        ) : null}
        {guardada && !fecha && !fechaInvalida && (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-body-sm text-muted-foreground">La reapertura aún no se ha aplicado. Captura el motivo y pulsa “Confirmar reapertura”.</p>
            <Button type="button" variant="outline" disabled={mutation.isPending} onClick={() => {
              setFecha(guardada);
              setMotivo("");
              setMotivoError(undefined);
            }}>Conservar cierre actual</Button>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button onClick={() => guardar(fecha)} disabled={mutation.isPending || fechaInvalida || (!fecha && !guardada)} loading={mutation.isPending}>
            <Save className="h-4 w-4 mr-2" aria-hidden="true" />
            {copy.labelBoton}
          </Button>
          {guardada && fecha !== "" ? (
            <Button
              variant="outline"
              onClick={() => setFecha("")}
              disabled={mutation.isPending}
            >
              <Unlock className="h-4 w-4 mr-2" aria-hidden="true" />
              Preparar reapertura
            </Button>
          ) : null}
        </div>
        <ConfirmActionDialog
          open={confirmOpen}
          onOpenChange={(o) => { if (o || !mutation.isPending) setConfirmOpen(o); }}
          title={copy.dialogTitle}
          description={copy.dialogDescription}
          variant={mostrarMotivo ? "destructive" : "default"}
          confirmLabel={copy.dialogConfirm}
          isPending={mutation.isPending}
          onConfirm={confirmarGuardar}
        />
      </CardContent>
    </Card>
  );
}
