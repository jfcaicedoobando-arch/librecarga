/**
 * Sección "Datos de la transferencia" del pago en lote a proveedor.
 * Extraída v13.450.2; rediseñada v13.498.0 con el layout del cobro en lote (CxC).
 */
import { etiquetaCuenta } from "@/features/anticipos-proveedor/domain/etiquetaCuenta";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/shared/MoneyInput";
import { Label } from "@/components/ui/label";
import { FormField } from "@/components/shared/FormField";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { referenciaTcLote } from "@/lib/financial/tcPar";
import { formatCurrency, formatTipoCambio } from "@/lib/formatters";
import { hoyMx } from "@/lib/date/mx";
import { metodosFor, referenciaHint, type OrigenProveedor } from "./pagoProveedorHelpers";
import { round2 } from "@/features/cxp/services/pagoProveedorLote";

interface CuentaLote {
  id: string;
  alias: string | null;
  banco: string;
  moneda: string;
}

interface Props {
  moneda: string;
  proveedorOrigen: OrigenProveedor;
  fecha: string;
  onFecha: (v: string) => void;
  total: string;
  onTotal: (v: number) => void;
  saldoTotal: number;
  tcDof: { usdMxn: number; eurMxn?: number | null; fecha: string; publicacionUsd?: string; fuente?: string } | null;
  /** T/C DOF de la moneda del lote (null si no hay publicación) y bloqueo. */
  tcEstado?: { aplicable?: number | null; bloqueado?: boolean };
  /** Control de deshabilitado e invalidez de la fecha de pago. */
  fechaControl?: { disabled?: boolean; onInvalidChange?: (invalid: boolean) => void };
  metodo: string;
  onMetodo: (v: string) => void;
  cuentaId: string;
  onCuentaId: (v: string) => void;
  cuentasMoneda: CuentaLote[];
  requiereCuenta: boolean;
  referencia: string;
  onReferencia: (v: string) => void;
}


export function DialogPagoLoteDatos(p: Props) {
  const tcValor = p.tcEstado?.aplicable ?? null;
  const tcBloqueado = p.tcEstado?.bloqueado ?? false;
  return (
    <FormDialogSection flat title="Datos de la transferencia">
      <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 md:grid-cols-3">
        <FormField label="Fecha del pago" htmlFor="lote-fecha">
          <DatePickerMx
            value={p.fecha}
            onChange={(v) => p.onFecha(v ?? "")}
            max={hoyMx()}
            disabled={p.fechaControl?.disabled}
            onInvalidChange={p.fechaControl?.onInvalidChange}
            className="w-full"
          />
        </FormField>
        <div className="space-y-1.5">
          <Label htmlFor="lote-total">Importe total</Label>
          <MoneyInput
            id="lote-total"
            value={p.total === "" ? null : Number(p.total)}
            currency={p.moneda}
            onChange={(n: number) => p.onTotal(round2(n))}
          />
          <p className="text-body-sm text-muted-foreground tabular-nums">
            Saldo {formatCurrency(p.saldoTotal, p.moneda)}
            {p.tcDof && tcValor ? ` · ${referenciaTcLote(p.moneda, formatTipoCambio(tcValor), p.tcDof)}` : ""}
          </p>
          {tcBloqueado && (
            <p className="text-body-sm font-medium text-warning">
              Sin tipo de cambio DOF {p.moneda}/MXN para esta fecha: el pago en lote queda bloqueado
              hasta que el T/C esté disponible.
            </p>
          )}
        </div>
        <FormField label="Medio de pago" htmlFor="lote-medio" hint="Catálogo interno">
          <Select value={p.metodo} onValueChange={p.onMetodo}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {metodosFor(p.proveedorOrigen).map((m) => (
                <SelectItem key={m} value={m}>{m}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        {p.requiereCuenta ? (
          <FormField label="Cuenta bancaria" htmlFor="lote-cuenta" hint="Requerida">
            <Select value={p.cuentaId} onValueChange={p.onCuentaId}>
              <SelectTrigger aria-required="true">
                <SelectValue placeholder={`Cuentas en ${p.moneda}`} />
              </SelectTrigger>
              <SelectContent>
                {p.cuentasMoneda.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{etiquetaCuenta(c)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        ) : (
          // MNY P1.2: en Efectivo no hay cuenta ni salida bancaria.
          <div className="space-y-1.5">
            <span className="text-body font-medium leading-none">Cuenta bancaria</span>
            <p className="text-body-sm text-muted-foreground">
              En efectivo no se usa cuenta bancaria: no se registra ninguna salida de dinero
              en tesorería.
            </p>
          </div>
        )}

        <FormField label="Referencia bancaria" htmlFor="lote-ref" className="sm:col-span-2">
          <Input
            value={p.referencia}
            placeholder={referenciaHint(p.metodo)}
            onChange={(e) => p.onReferencia(e.target.value)}
          />
        </FormField>
      </div>
    </FormDialogSection>
  );
}
