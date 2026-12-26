/**
 * Pago en lote a proveedor: una transferencia bancaria contra varias facturas
 * del mismo proveedor y misma moneda (reparto FIFO editable renglón a renglón).
 */
import { useState } from "react";
import { Layers, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/shared/Hint";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { usePagoLoteState } from "@/features/cxp/hooks/usePagoLoteState";
import { formatCurrency } from "@/lib/formatters";
import { type FacturaLoteCandidata } from "@/features/cxp/services/pagoProveedorLote";
import { usePagoLotePreflight } from "../hooks/usePagoLotePreflight";
import { DialogPagoLoteDatos } from "./DialogPagoLoteDatos";
import { DialogPagoLoteRenglones } from "./DialogPagoLoteRenglones";
import { DialogPagoLoteResumen } from "./DialogPagoLoteResumen";
import { type OrigenProveedor } from "./pagoProveedorHelpers";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  proveedorId: string;
  proveedorNombre: string;
  proveedorOrigen: OrigenProveedor;
  moneda: string;
  facturas: FacturaLoteCandidata[];
  onDone: () => void;
}

export function DialogPagoLoteProveedor(p: Props) {
  const preflight = usePagoLotePreflight(p.open, p.facturas, p.proveedorId, p.moneda);
  const s = usePagoLoteState({
    open: p.open,
    proveedorId: p.proveedorId,
    proveedorOrigen: p.proveedorOrigen,
    moneda: p.moneda,
    facturas: preflight.facturas,
    preflightPendiente: preflight.pendiente,
    preflightError: preflight.error,
    onOpenChange: p.onOpenChange,
    onDone: p.onDone,
  });

  const verificando = preflight.pendiente && !preflight.fallo;
  const mostrarAlertaPreflight = Boolean(preflight.error) && !verificando;
  const [fechaInvalida, setFechaInvalida] = useState(false);

  const submitDisabled = !!s.error || fechaInvalida;
  const footer = (
    <>
      <FormDialogCancelarBoton onCancelar={() => p.onOpenChange(false)} disabled={s.guardando} />
      <Hint label={s.error ?? (fechaInvalida ? "Corrige la fecha del pago." : undefined)}>
        <span className="inline-flex" tabIndex={submitDisabled ? 0 : undefined}>
          <Button onClick={() => { if (!fechaInvalida) s.submit(); }} disabled={submitDisabled} loading={s.guardando}>
            {s.guardando ? "Guardando…" : "Registrar pago en lote"}
          </Button>
        </span>
      </Hint>
    </>
  );

  return (
    <FormDialogShell
      open={p.open}
      onOpenChange={(open) => { if (open || !s.guardando) p.onOpenChange(open); }}
      isDirty={s.isDirty}
      busy={s.guardando}
      icon={Layers}
      title="Pago en lote a proveedor"
      description={`Una sola transferencia a ${p.proveedorNombre} repartida entre ${p.facturas.length} facturas en ${p.moneda}.`}
      size="3xl"
      bodyClassName="py-4 space-y-4"
      headerAside={
        <div className="pr-6 leading-tight text-right space-y-0.5">
          <div className="flex items-center justify-end gap-1.5">
            <span className="text-overline text-muted-foreground">Saldo seleccionado</span>
            <Badge variant="outline" size="xs">{p.moneda}</Badge>
          </div>
          <p className="text-body font-semibold tabular-nums">
            {formatCurrency(s.saldoTotal, p.moneda)}
          </p>
          <p className="text-label text-muted-foreground tabular-nums">
            {p.facturas.length} factura{p.facturas.length === 1 ? "" : "s"}
          </p>
        </div>
      }
      stickyBottom={
        <DialogPagoLoteResumen
          facturas={preflight.facturas}
          renglones={s.renglones}
          moneda={p.moneda}
          totalRepartido={s.totalRepartido}
          sinAsignar={s.sinAsignar}
          error={s.error}
        />
      }
      footer={footer}
    >
      <fieldset disabled={s.guardando} className="min-w-0 space-y-4">
      {verificando && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-body-sm text-muted-foreground"
        >
          <Loader2 className="size-4 animate-spin shrink-0" aria-hidden />
          <span>Verificando aprobación y saldos vigentes de las facturas…</span>
        </div>
      )}

      {mostrarAlertaPreflight && (
        <Alert variant="warning">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>{preflight.error}</span>
            {preflight.fallo && (
              <Button variant="outline" size="sm" onClick={() => void preflight.reintentar()}>
                Reintentar
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      <DialogPagoLoteDatos
        moneda={p.moneda}
        proveedorOrigen={p.proveedorOrigen}
        fecha={s.fecha}
        onFecha={s.setFecha}
        fechaControl={{ disabled: s.guardando, onInvalidChange: setFechaInvalida }}
        total={s.total}
        onTotal={s.recalcular}
        saldoTotal={s.saldoTotal}
        tcDof={s.tcDof}
        tcEstado={{ aplicable: s.tcAplicable, bloqueado: s.tcBloqueado }}
        metodo={s.metodo}
        onMetodo={s.setMetodo}
        cuentaId={s.cuentaId}
        onCuentaId={s.setCuentaId}
        cuentasMoneda={s.cuentasMoneda}
        requiereCuenta={s.requiereCuenta}
        referencia={s.referencia}
        onReferencia={s.setReferencia}
      />

      <FormDialogSection
        flat
        title="Reparto entre facturas"
        description="Se paga primero lo que vence antes. Puedes ajustar cada importe."
      >
        <DialogPagoLoteRenglones
          facturas={preflight.facturas}
          renglones={s.renglones}
          moneda={p.moneda}
          onMontoChange={s.setMonto}
        />
      </FormDialogSection>

      <FormDialogSection flat>
        <div className="space-y-1.5">
          <Label htmlFor="lote-notas">Notas</Label>
          <Textarea
            id="lote-notas"
            value={s.notas}
            onChange={(e) => s.setNotas(e.target.value)}
            rows={2}
            placeholder="Observaciones de la transferencia (opcional)"
          />
        </div>
      </FormDialogSection>
      </fieldset>
    </FormDialogShell>
  );
}
