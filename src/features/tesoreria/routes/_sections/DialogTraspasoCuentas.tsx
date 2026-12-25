/**
 * Modal para registrar un traspaso entre cuentas propias de banco.
 *
 * La operación genera atómicamente el cargo (origen), abono (destino) y
 * comisión opcional en `bbva_movimientos`, todos auto-conciliados.
 */
import { Alert, AlertDescription } from "@/components/ui/alert";
import { cuentasActivasParaTraspaso } from "@/features/tesoreria/domain/cuentasTraspaso";
import { resumenTraspaso } from "@/features/tesoreria/domain/traspasoResumen";
import { useSaldoTraspaso } from "@/features/tesoreria/hooks/useSaldoTraspaso";
import { useOrgFilter } from "@/hooks/shared/useOrgFilter";
import { useEffect } from "react";
import { ArrowRightLeft } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TraspasoCuentaSelect } from "./TraspasoCuentaSelect";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogFooter } from "@/components/shared/FormDialogFooter";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { TraspasoImportes } from "./TraspasoImportes";
import { TraspasoConversion } from "./TraspasoConversion";
import { useRegistrarTraspaso } from "@/features/tesoreria/hooks/useTraspasos";
import {
  useTraspasoForm, traspasoSucio, partesTraspaso, conceptoTraspaso,
} from "@/features/tesoreria/hooks/useTraspasoForm";

import { usePayloadRequestId, scopeDePayload } from "@/lib/idempotency";
import type { Tables } from "@/integrations/supabase/types";

type Cuenta = Tables<"cuentas_bancarias">;

interface DialogTraspasoCuentasProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cuentas: Cuenta[];
}

const FORM_ID = "form-traspaso-cuentas";

export function DialogTraspasoCuentas({ open, onOpenChange, cuentas }: DialogTraspasoCuentasProps) {
  const { organizationId, orgListo } = useOrgFilter();
  const cuentasActivas = cuentasActivasParaTraspaso(cuentas).filter((c) => orgListo && !!organizationId && c.organization_id === organizationId);
  const faltanCuentas = cuentasActivas.length < 2;
  const {
    state, setField, origen, destino, mismoMoneda, par, factorOrigenDestino, montoDestino, error,
    fechaTcDof, tcEsManual, fechaInicial, fechaMinima, errorFecha, revisarCaptura, capturasNegativas,
    corteOrigen, corteDestino,
  } = useTraspasoForm(open, cuentasActivas);
  const { mutate: registrar, isPending } = useRegistrarTraspaso();
  const importes = resumenTraspaso({ montoOrigen: state.montoOrigen, comision: state.comision, montoDestino });
  const saldo = useSaldoTraspaso(origen, importes.totalCargoOrigen);

  // La clave depende del contenido del traspaso. Actualizar el saldo conserva
  // la misma clave para que la base pueda reconocer reintentos.
  const clientRequestId = usePayloadRequestId();
  useEffect(() => {
    if (!open) clientRequestId.reset();
  }, [open, clientRequestId]);

  // BL-04: la RPC recibe el multiplicador origen→destino. El usuario captura
  // la cotización a la mexicana (pesos por dólar) y aquí se deriva el factor.
  const tipoCambioFinal = mismoMoneda ? 1 : (factorOrigenDestino ?? 0);
  const bloqueado = faltanCuentas || !!error || isPending || saldo.bloqueado || !(tipoCambioFinal > 0);

  // YG-04: hay datos capturados que se perderían al cerrar el modal.
  // MNY P2.4: incluye la fecha si el usuario la movió respecto a la de apertura.
  const isDirty = traspasoSucio(state, fechaInicial) || Object.values(capturasNegativas ?? {}).some(Boolean);

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (bloqueado) return;
    registrar(
      {
        cuentaOrigenId: state.origenId,
        cuentaDestinoId: state.destinoId,
        fecha: state.fecha,
        montoOrigen: state.montoOrigen,
        tipoCambio: tipoCambioFinal,
        comision: state.comision,
        concepto: conceptoTraspaso(state),
        referencia: state.referencia.trim(),
        clientRequestId: clientRequestId.get(
          scopeDePayload(partesTraspaso(state, tipoCambioFinal)),
        ),
      },
      {
        onSuccess: () => {
          clientRequestId.reset();
          onOpenChange(false);
        },
      },
    );
  };

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      icon={ArrowRightLeft}
      title="Traspaso entre cuentas propias"
      description="Registra en el ERP un traspaso ya realizado entre cuentas de tu empresa. No envía dinero al banco. El cargo y el abono quedarán registrados. Coteja ambos con los estados de cuenta."
      size="lg"
      formId={FORM_ID}
      onSubmit={handleSubmit}
      isDirty={isDirty}
      busy={isPending}
      footer={
        <FormDialogFooter
          formId={FORM_ID}
          onCancel={() => onOpenChange(false)}
          confirmLabel={isPending ? "Registrando traspaso…" : "Registrar traspaso"}
          loading={isPending}
          disabled={bloqueado}
        />
      }
    >
      {faltanCuentas && <Alert><AlertDescription>
        Se necesitan al menos dos cuentas bancarias activas para registrar un traspaso.
        Solicita su registro o activación a un administrador o a Tesorería.
      </AlertDescription></Alert>}
      <FormDialogSection title="Cuentas" description="Selecciona la cuenta de origen y destino.">
        <TraspasoCuentaSelect
          id="traspaso-origen"
          label="Cuenta origen"
          cuentas={cuentasActivas}
          value={state.origenId}
          onChange={(v) => setField("origenId", v)}
        />
        <TraspasoCuentaSelect
          id="traspaso-destino"
          label="Cuenta destino"
          cuentas={cuentasActivas}
          value={state.destinoId}
          onChange={(v) => setField("destinoId", v)}
        />
      </FormDialogSection>

      <TraspasoImportes
        fecha={state.fecha}
        fechaMinima={fechaMinima}
        corteOrigen={corteOrigen}
        corteDestino={corteDestino}
        errorFecha={errorFecha}
        montoOrigen={state.montoOrigen}
        comision={state.comision}
        monedaOrigen={origen?.moneda}
        onFechaChange={(v) => setField("fecha", v)}
        onMontoChange={(v) => setField("montoOrigen", v)}
        onComisionChange={(v) => setField("comision", v)}
        onCaptura={revisarCaptura}
        capturasNegativas={capturasNegativas}
      />

      {origen && destino && !errorFecha && (
        <TraspasoConversion
          saldo={saldo}
          importes={importes}
          monedaOrigen={origen.moneda}
          monedaDestino={destino.moneda}
          mismoMoneda={!!mismoMoneda}
          par={par}
          tcQuote={state.tcQuote}
          onTcQuoteChange={(v) => setField("tcQuote", v)}
          fechaTcDof={fechaTcDof}
          tcEsManual={tcEsManual}
        />
      )}

      <FormDialogSection title="Detalles" cols={1}>
        <div className="space-y-1.5">
          <Label htmlFor="traspaso-concepto">Concepto</Label>
          <Input
            id="traspaso-concepto"
            value={state.concepto}
            onChange={(e) => setField("concepto", e.target.value)}
            placeholder="Traspaso entre cuentas propias"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="traspaso-referencia">Referencia</Label>
          <Input
            id="traspaso-referencia"
            value={state.referencia}
            onChange={(e) => setField("referencia", e.target.value)}
            placeholder="Referencia del banco"
          />
        </div>
        {error && (
          <p className="text-body-sm text-destructive" role="alert">
            {error}
          </p>
        )}
      </FormDialogSection>
    </FormDialogShell>
  );
}
