import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { Input } from "@/components/ui/input";
import { NumericInput } from "@/components/shared/NumericInput";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { hoyMx } from "@/lib/date/hoyMx";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { FORMAS_COBRO_SAT } from "../domain/formaPagoCobro";
import { etiquetaCuenta } from "@/features/anticipos-proveedor/domain/etiquetaCuenta";
import { AvisoFechaPreviaCorte } from "@/components/shared/AvisoFechaPreviaCorte";
import { CampoTipoCambio, type CampoTcProps } from "./CampoTipoCambio";

export interface PagoFormValues {
  fecha: string;
  monto: string;
  moneda: string;
  formaPago: string;
  referencia: string;
  notas: string;
  /** Cuenta donde entró el dinero (opcional). "" = no registrar en banco. */
  cuentaBancariaId: string;
  /** TC convenido (MXN por divisa). "" o ausente = DOF de la fecha. */
  tipoCambioManual?: string;
}

interface CuentaCobro {
  activa?: boolean;
  id: string;
  alias: string;
  banco: string;
  moneda: string;
  fecha_saldo_inicial: string;
}

interface Props {
  values: PagoFormValues;
  onChange: <K extends keyof PagoFormValues>(k: K, v: PagoFormValues[K]) => void;
  consultaCuentas: ConsultaCuentas;
  tc?: Omit<CampoTcProps, "values" | "onChange">;
  onInvalidChange?: (invalid: boolean) => void;
}

const SIN_CUENTA = "sin-cuenta";

interface ConsultaCuentas {
  data?: CuentaCobro[];
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
  refetch: () => unknown;
}

function EstadoCuentas({ consulta, sinCuentas, moneda }: { consulta: ConsultaCuentas; sinCuentas: boolean; moneda: string }) {
  return (
    <>
      {consulta.isLoading && <p role="status" className="text-label text-muted-foreground">Consultando cuentas bancarias…</p>}
      {consulta.isError && (
        <ErrorStateInline
          title="No se pudieron consultar las cuentas bancarias"
          message="Reintenta la consulta o registra el cobro sin cuenta para conciliarlo después."
          onRetry={() => void consulta.refetch()}
          retrying={consulta.isFetching}
        />
      )}
      {!consulta.isLoading && !consulta.isError && sinCuentas && (
        <p className="text-label text-warning">
          No hay cuentas bancarias en {moneda}. Registra el cobro y concílialo después.
        </p>
      )}
    </>
  );
}

export function PagoFormFields({ values, onChange, consultaCuentas, tc, onInvalidChange }: Props) {
  // C4: sólo cuentas en la MISMA moneda del cobro. Antes se listaban todas y un
  // cobro en USD podía abonarse a una cuenta MXN con la cifra en dólares.
  const cuentasCompatibles = (consultaCuentas.data ?? []).filter((c) => c.moneda === values.moneda && c.activa !== false);
  const cuentaSel = cuentasCompatibles.find((c) => c.id === values.cuentaBancariaId) ?? null;
  const seleccionInvalida = Boolean(values.cuentaBancariaId) && !cuentaSel;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div className="space-y-1">
        <Label htmlFor="pago-fecha">Fecha de pago</Label>
        <DatePickerMx
          id="pago-fecha"
          autoFocus
          title="Fecha de pago"
          value={values.fecha}
          onChange={(v) => onChange("fecha", v)}
          max={hoyMx()}
          onInvalidChange={onInvalidChange}
          className="w-full"
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="pago-forma">Forma de pago</Label>
        <Select value={values.formaPago} onValueChange={(v) => onChange("formaPago", v)}>
          <SelectTrigger id="pago-forma"><SelectValue /></SelectTrigger>
          <SelectContent>
            {FORMAS_COBRO_SAT.map((f) => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="pago-monto">Monto</Label>
        <NumericInput
          id="pago-monto"
          aria-label="Monto del pago"
          decimals
          value={Number(values.monto) || 0}
          onChange={(n) => onChange("monto", n === 0 ? "" : String(n))}
          className="h-10 text-right tabular-nums"
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="pago-moneda">Moneda</Label>
        <Select value={values.moneda} onValueChange={(v) => onChange("moneda", v)}>
          <SelectTrigger id="pago-moneda"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="MXN">MXN</SelectItem>
            <SelectItem value="USD">USD</SelectItem>
            <SelectItem value="EUR">EUR</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {tc && <CampoTipoCambio values={values} onChange={onChange} {...tc} />}

      <div className="sm:col-span-2 space-y-1">
        <Label htmlFor="cobro-cuenta">Cuenta donde entró el dinero (opcional)</Label>
        <Select
          value={values.cuentaBancariaId || SIN_CUENTA}
          onValueChange={(v) => onChange("cuentaBancariaId", v === SIN_CUENTA ? "" : v)}
        >
          <SelectTrigger id="cobro-cuenta"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={SIN_CUENTA}>No registrar en banco todavía</SelectItem>
            {cuentasCompatibles.map((c) => (
              <SelectItem key={c.id} value={c.id}>{etiquetaCuenta(c)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <EstadoCuentas
          consulta={consultaCuentas}
          sinCuentas={cuentasCompatibles.length === 0}
          moneda={values.moneda}
        />
        {!consultaCuentas.isLoading && !consultaCuentas.isError && seleccionInvalida && (
          <p className="text-label text-destructive">
            La cuenta elegida ya no está disponible en {values.moneda}. Selecciona otra cuenta o elige registrar sin banco.
          </p>
        )}
        <p className="text-label text-muted-foreground">
          {cuentaSel
            ? "El depósito se registrará en el auxiliar. Quedará pendiente el cotejo con el estado bancario."
            : "Banco por identificar. El cobro se aplicará a la factura sin sumar al banco. Identifica la cuenta en Tesorería antes de conciliar."}
        </p>
        <AvisoFechaPreviaCorte
          fecha={values.fecha}
          corte={cuentaSel?.fecha_saldo_inicial}
          aliasCuenta={cuentaSel?.alias}
        />
      </div>
      <div className="sm:col-span-2 space-y-1">
        <Label htmlFor="pago-referencia">Referencia</Label>
        <Input
          id="pago-referencia"
          spellCheck={false}
          value={values.referencia}
          onChange={(e) => onChange("referencia", e.target.value)}
          placeholder="Folio SPEI, cheque…"
        />
      </div>
      <div className="sm:col-span-2 space-y-1">
        <Label htmlFor="pago-notas">Notas</Label>
        <Textarea
          id="pago-notas"
          value={values.notas}
          onChange={(e) => onChange("notas", e.target.value)}
          rows={2}
        />
      </div>

    </div>
  );
}
