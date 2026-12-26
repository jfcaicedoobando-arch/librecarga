import { etiquetaCuenta } from "@/features/anticipos-proveedor/domain/etiquetaCuenta";
import type { FormPago } from "@/features/tesoreria/domain/intentoPagoProgramado";
/**
 * Diálogo "Ejecutar pago" de la bandeja de pagos programados.
 * Extraído de `TesoreriaPagosProgramados` para bajar su tamaño/complejidad.
 */
import { useState } from "react";
import { Wallet } from "lucide-react";
import { Input } from "@/components/ui/input";
import { PagoProgramadoTipoCambio } from "./PagoProgramadoTipoCambio";
import { esPagoEfectivo } from "@/features/tesoreria/domain/conciliacionPago";
import { erroresPagoProgramado } from "@/features/tesoreria/domain/pagoProgramadoValidacion";
import { hoyMx } from "@/lib/date/mx";
import { MoneyInput } from "@/components/shared/MoneyInput";
import { Label } from "@/components/ui/label";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogFooter } from "@/components/shared/FormDialogFooter";
import { formatCurrency } from "@/lib/formatters";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";

import type { FacturaProgramable } from "@/features/tesoreria/domain/pagosProgramados";
import type { CuentaBancaria } from "@/features/tesoreria/services";
import type { useCuentasBancarias } from "@/features/tesoreria/hooks/useTesoreriaCuentas";

export type { FormPago };

type ConsultaCuentas = Pick<ReturnType<typeof useCuentasBancarias>, "isLoading" | "isError" | "isFetching" | "refetch">;

interface Props {
  facturaPago: FacturaProgramable | null;
  onClose: () => void;
  cuentasCompatibles: CuentaBancaria[];
  consultaCuentas: ConsultaCuentas;
  form: FormPago;
  setField: <K extends keyof FormPago>(key: K, value: FormPago[K]) => void;
  onEjecutar: () => void;
  recuperando?: boolean;
  isDirty?: boolean;
  isPending: boolean;
}

const FORM_ID = "form-ejecutar-pago";

function cuentaElegible(consulta: ConsultaCuentas, cuentas: CuentaBancaria[], cuentaId: string) {
  return !consulta.isError && !consulta.isLoading && cuentas.some((cuenta) => cuenta.id === cuentaId);
}

function CampoCuenta({ cuentas, consulta, moneda, value, onChange }: {
  cuentas: CuentaBancaria[];
  consulta: ConsultaCuentas;
  moneda?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const sinOpciones = consulta.isLoading || consulta.isError || cuentas.length === 0;
  return (
    <div className="sm:col-span-2 space-y-1">
      <Label htmlFor="pago-cuenta">Cuenta bancaria *</Label>
      <Select value={value} onValueChange={onChange} disabled={sinOpciones}>
        <SelectTrigger id="pago-cuenta" aria-describedby={sinOpciones ? "pago-cuenta-estado" : undefined}>
          <SelectValue placeholder="Selecciona cuenta…" />
        </SelectTrigger>
        <SelectContent>
          {cuentas.map((c) => (
            <SelectItem key={c.id} value={c.id}>{etiquetaCuenta(c)}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {sinOpciones && (
        <div id="pago-cuenta-estado">
          {consulta.isError ? (
            <ErrorStateInline
              title="No pudimos cargar las cuentas bancarias"
              message="Reintenta para consultar las cuentas de esta moneda."
              onRetry={() => void consulta.refetch()}
              retrying={consulta.isFetching}
            />
          ) : (
            <p role="status" className="text-body-sm text-muted-foreground">
              {consulta.isLoading ? "Cargando cuentas bancarias…" : `Sin cuentas en ${moneda}.`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function descripcionFactura(facturaPago: Props["facturaPago"]) {
  return facturaPago
          ? `Factura ${facturaPago.folio_proveedor || "sin folio"} · ${facturaPago.proveedor_nombre ?? "Proveedor"} · Saldo ${formatCurrency(facturaPago.saldo, facturaPago.moneda)}`
          : undefined;
}

function permiteConfirmar(recuperando: boolean, sinErrores: boolean, efectivo: boolean, cuentaValida: boolean, fechaInvalida: boolean) {
  return !fechaInvalida && (recuperando || (sinErrores && (efectivo || cuentaValida)));
}

export function EjecutarPagoDialog({
  facturaPago, onClose, cuentasCompatibles, consultaCuentas, form, setField, onEjecutar, isDirty, isPending, recuperando = false,
}: Props) {
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const efectivo = esPagoEfectivo(form.metodoPago);
  const hoy = hoyMx();
  const moneda = facturaPago?.moneda ?? "MXN";
  const errores = erroresPagoProgramado(form, facturaPago ?? { moneda: "MXN" }, hoy);
  const cuentaValida = cuentaElegible(consultaCuentas, cuentasCompatibles, form.cuentaBancariaId);
  const puedeEjecutar = !!facturaPago && permiteConfirmar(recuperando, Object.keys(errores).length === 0, efectivo, cuentaValida, fechaInvalida);

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!puedeEjecutar || isPending) return;
    onEjecutar();
  };

  return (
    <FormDialogShell
      open={!!facturaPago}
      onOpenChange={(v) => { if (!v) onClose(); }}
      icon={Wallet}
      title="Registrar pago realizado"
      description={descripcionFactura(facturaPago)}
      formId={FORM_ID}
      onSubmit={handleSubmit}
      isDirty={isDirty}
      busy={isPending}
      bodyClassName="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:space-y-0"
      footer={
        <FormDialogFooter
          formId={FORM_ID}
          onCancel={onClose}
          confirmLabel={recuperando ? "Confirmar el pago original" : "Registrar pago"}
          loading={isPending}
          disabled={!puedeEjecutar || isPending}
        />
      }
    >
      <p className="sm:col-span-2 text-body-sm text-muted-foreground">Registra un pago ya realizado y aplícalo a la factura. El ERP no envía dinero al banco.</p>
      {recuperando && <p role="status" className="sm:col-span-2">Hay un pago por confirmar. Reintenta con los datos del registro original.</p>}
      <fieldset disabled={recuperando || isPending} className="contents">
        {efectivo ? (
          <p className="sm:col-span-2 text-body-sm text-muted-foreground">Efectivo: se registra sin cuenta ni movimiento bancario.</p>
        ) : (
          <CampoCuenta
            cuentas={cuentasCompatibles}
            consulta={consultaCuentas}
            moneda={moneda}
            value={form.cuentaBancariaId}
            onChange={(valor) => setField("cuentaBancariaId", valor)}
          />
        )}
        <div>
          <Label htmlFor="pago-fecha">Fecha *</Label>
          <DatePickerMx id="pago-fecha" value={form.fecha} onChange={(v) => setField("fecha", v)} onInvalidChange={setFechaInvalida} disabled={recuperando || isPending} className="w-full" calendarMin={facturaPago?.fecha_emision ?? undefined} calendarMax={hoy} errorText={errores.fecha} />
        </div>

        <div>
          <Label htmlFor="pago-monto">Monto *</Label>
          <MoneyInput
            id="pago-monto"
            value={form.monto}
            onChange={(n: number) => setField("monto", n)}
            currency={moneda}
            aria-invalid={!!errores.monto}
            aria-describedby={errores.monto ? "pago-monto-error" : undefined}
          />
          {errores.monto && <p id="pago-monto-error" role="alert" className="text-body-sm text-destructive">{errores.monto}</p>}
        </div>
        <div>
          <Label htmlFor="pago-metodo">Medio de pago</Label>
          <Select value={form.metodoPago} onValueChange={(v) => setField("metodoPago", v)}>
            <SelectTrigger id="pago-metodo"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="Transferencia">Transferencia</SelectItem>
              <SelectItem value="Cheque">Cheque</SelectItem>
              <SelectItem value="Efectivo">Efectivo</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <PagoProgramadoTipoCambio moneda={moneda} monto={form.monto}
          tipoCambio={form.tipoCambio} error={errores.tipoCambio} onChange={(v) => setField("tipoCambio", v)} />
        <div>
          <Label htmlFor="pago-referencia">Referencia</Label>
          <Input id="pago-referencia" name="referencia" spellCheck={false} value={form.referencia} onChange={(e) => setField("referencia", e.target.value)} />
          </div>
      </fieldset>
    </FormDialogShell>
  );
}
