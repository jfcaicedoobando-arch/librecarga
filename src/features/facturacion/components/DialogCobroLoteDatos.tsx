/**
 * Sección "Datos del depósito" del cobro en lote de cliente.
 */
import { etiquetaCuenta } from "@/features/anticipos-proveedor/domain/etiquetaCuenta";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/shared/MoneyInput";
import { Label } from "@/components/ui/label";
import { FormField } from "@/components/shared/FormField";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { referenciaTcLote } from "@/lib/financial/tcPar";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { hoyMx } from "@/lib/date/hoyMx";
import { FORMAS_COBRO_SAT } from "../domain/formaPagoCobro";
import { round2 } from "@/features/facturacion/services/pagoClienteLote";

interface CuentaLote {
  id: string;
  alias: string | null;
  banco: string;
  moneda: string;
}

interface EstadoConsulta {
  isFetching: boolean;
  isError: boolean;
  refetch: () => unknown;
}

interface Props {
  consultaCuentas?: EstadoConsulta;
  consultaTc?: EstadoConsulta;
  moneda: string;
  fecha: string;
  onFecha: (v: string) => void;
  disabled?: boolean;
  onInvalidChange?: (invalid: boolean) => void;
  total: string;
  onTotal: (v: number) => void;
  saldoTotal: number;
  tcDof: { usdMxn: number; eurMxn: number | null; fecha: string; publicacionUsd?: string; fuente?: string } | null;
  formaPago: string;
  onFormaPago: (v: string) => void;
  cuentaId: string;
  onCuentaId: (v: string) => void;
  cuentasMoneda: CuentaLote[];
  referencia: string;
  onReferencia: (v: string) => void;
}


function AvisoTipoCambio({ moneda, fecha, consulta }: { moneda: string; fecha: string; consulta?: EstadoConsulta }) {
  const dia = fecha ? formatDate(fecha) : "";
  const mensaje = !fecha ? "Selecciona la fecha del cobro para consultar el tipo de cambio." : consulta?.isFetching
    ? `Consultando el tipo de cambio de ${moneda} para el ${dia}…`
    : consulta?.isError ? `No se pudo consultar el tipo de cambio de ${moneda} para el ${dia}.`
    : `Sin tipo de cambio de ${moneda} disponible para el ${dia}.`;
  return <Alert variant="warning" className="mb-3">
    <AlertDescription className="text-body-sm">
      {mensaje}
      {fecha && consulta && !consulta.isFetching && (
        <Button type="button" variant="link" size="sm" onClick={() => void consulta.refetch()}>Reintentar tipo de cambio</Button>
      )}
    </AlertDescription>
  </Alert>;
}

function AvisoCuentas({ moneda, consulta, vacio }: { moneda: string; consulta?: EstadoConsulta; vacio: boolean }) {
  if (consulta?.isFetching) return <p role="status" className="text-body-sm">Consultando las cuentas bancarias…</p>;
  if (consulta?.isError) return <div role="status" className="text-body-sm">
    No se pudieron consultar las cuentas bancarias.
    <Button type="button" variant="link" size="sm" onClick={() => void consulta.refetch()}>Reintentar cuentas</Button>
  </div>;
  return vacio ? <p role="status" className="text-body-sm text-muted-foreground">Sin cuentas bancarias activas en {moneda}.</p> : null;
}

export function DialogCobroLoteDatos(p: Props) {
  // Ola 5 · RG4-11: el hint nombra la moneda real del TC mostrado.
  const tcValor = p.moneda === "EUR" ? p.tcDof?.eurMxn : p.tcDof?.usdMxn;
  const hintTc = p.tcDof && tcValor ? ` · ${referenciaTcLote(p.moneda, tcValor, p.tcDof)}` : "";
  // Ola 11 · RFE-03 (patrón FE-01): lote extranjero sin TC → aviso explícito.
  const tcFaltante = p.moneda !== "MXN" && !tcValor;
  return (
    <FormDialogSection flat title="Datos del depósito">
      {tcFaltante && <AvisoTipoCambio moneda={p.moneda} fecha={p.fecha} consulta={p.consultaTc} />}
      <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 md:grid-cols-3">
        <FormField label="Fecha del cobro" htmlFor="cobro-lote-fecha" hint="Formato DD/MM/AAAA.">
          <DatePickerMx
            value={p.fecha}
            onChange={(v) => p.onFecha(v ?? "")}
            max={hoyMx()}
            disabled={p.disabled}
            onInvalidChange={p.onInvalidChange}
            className="w-full"
          />
        </FormField>
        <div className="space-y-1.5">
          <Label htmlFor="cobro-lote-total">Importe recibido</Label>
          <MoneyInput
            id="cobro-lote-total"
            autoFocus
            value={p.total === "" ? null : Number(p.total)}
            currency={p.moneda}
            onChange={(n: number) => p.onTotal(round2(n))}
          />

          <p className="truncate text-body-sm text-muted-foreground tabular-nums">
            Saldo {formatCurrency(p.saldoTotal, p.moneda)}
            {hintTc}
          </p>
        </div>
        <FormField label="Forma de pago" htmlFor="cobro-lote-forma" hint="Catálogo SAT">
          <Select value={p.formaPago} onValueChange={p.onFormaPago}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {FORMAS_COBRO_SAT.map((f) => (
                <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField label="Cuenta bancaria" htmlFor="cobro-lote-cuenta" hint="Opcional">
          <Select value={p.cuentaId} onValueChange={p.onCuentaId}>
            <SelectTrigger>
              <SelectValue placeholder={`Cuentas en ${p.moneda}`} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="sin-cuenta">Registrar sin cuenta bancaria</SelectItem>
              {p.cuentasMoneda.map((c) => (
                <SelectItem key={c.id} value={c.id}>{etiquetaCuenta(c)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <AvisoCuentas moneda={p.moneda} consulta={p.consultaCuentas} vacio={!p.cuentasMoneda.length} />
        <FormField label="Referencia bancaria" htmlFor="cobro-lote-ref" className="sm:col-span-2">
          <Input
            value={p.referencia}
            placeholder="Número de operación del depósito"
            onChange={(e) => p.onReferencia(e.target.value)}
          />
        </FormField>
      </div>
    </FormDialogSection>
  );
}
