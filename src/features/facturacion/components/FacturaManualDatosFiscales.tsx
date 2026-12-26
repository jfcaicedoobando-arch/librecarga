/**
 * Grid de datos fiscales para `DialogNuevaFacturaManual`.
 * Extraído para mantener el dialog principal < 200 LOC.
 *
 * v13.312.27 (QW5 Tanda 2):
 * - Se agrega EUR como moneda soportada (multi-moneda manual).
 * - Botón "Traer TC DOF" al lado del input `tipo_cambio`, sólo visible cuando
 *   `moneda ∈ {USD, EUR}`. Reutiliza `useBanxicoTipoCambio`, que ya conoce
 *   ambas series (SF43718 para USD, SF46410 para EUR).
 */
import { UsoCfdiIngresoSelect } from "./UsoCfdiIngresoSelect";
import { Input } from "@/components/ui/input";
import { Hint } from "@/components/shared/Hint";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { validarFormaMetodoPago } from "@/lib/financial/formaMetodoPago";
import { RefreshCcw, Loader2 } from "lucide-react";
import { FORMAS_PAGO_SAT, METODOS_PAGO_SAT } from "@/constants/catalogosSAT";
import { useBanxicoTipoCambio } from "@/features/facturacion/hooks/useBanxicoTipoCambio";
import {
  ayudaTcContraMxn,
  etiquetaTcContraMxn,
  TC_PLACEHOLDER_MXN,
} from "@/lib/financial/tcPar";
import type { Moneda } from "@/types/db";

export type MonedaManual = Moneda;
const MONEDAS: readonly MonedaManual[] = ["MXN", "USD", "EUR"];

export interface DatosFiscalesValue {
  serie: string;
  fechaEmision: string;
  diasCredito: number;
  moneda: MonedaManual;
  usoCfdi: string;
  formaPago: string;
  metodoPago: string;
  tipoCambio: number;
}

interface Props {
  receptor?: { rfc: string; regimen: string };
  value: DatosFiscalesValue;
  onChange: (patch: Partial<DatosFiscalesValue>) => void;
  /** Cuando true, los días de crédito se muestran readonly (source of truth = perfil del cliente). */
  diasReadonly?: boolean;
  diasReadonlyReason?: string;
}

export function FacturaManualDatosFiscales({ value, onChange, diasReadonly, diasReadonlyReason, receptor }: Props) {
  // B-03: TC DOF vigente en la fecha de emisión capturada, no el de hoy.
  const traerTc = useBanxicoTipoCambio(value.moneda, (tc) => {
    if (tc && tc > 0) onChange({ tipoCambio: tc });
  }, value.fechaEmision);
  const requiereTc = value.moneda !== "MXN";
  const formaFijada = value.metodoPago === "PPD";
  const errorFormaMetodo = validarFormaMetodoPago(value.formaPago, value.metodoPago)[0]?.message;
  const descripcionForma = [
    formaFijada && "factura-manual-forma-ayuda",
    errorFormaMetodo && "factura-manual-forma-error",
  ].filter(Boolean).join(" ") || undefined;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
      <div className="space-y-1.5">
        <Label htmlFor="factura-manual-dias-credito">Días de crédito</Label>
        <Hint label={diasReadonly ? diasReadonlyReason : undefined}>
          <span className="inline-flex w-full" tabIndex={diasReadonly ? 0 : undefined}>
            <Input
              id="factura-manual-dias-credito"
              name="diasCredito"
              type="number" inputMode="numeric" min={0} max={365} value={value.diasCredito}
              onChange={(e) => onChange({ diasCredito: Math.max(0, Number(e.target.value) || 0) })}
              readOnly={diasReadonly}
              disabled={diasReadonly}
            />
          </span>
        </Hint>
        {diasReadonly && diasReadonlyReason && (
          <p className="text-label text-muted-foreground">{diasReadonlyReason}</p>
        )}
      </div>
      <div className="space-y-1.5">
        <Label id="factura-manual-moneda">Moneda</Label>
        <ToggleGroup
          type="single"
          value={value.moneda}
          aria-labelledby="factura-manual-moneda"
          aria-required
          orientation="horizontal"
          className="flex w-fit flex-wrap"
          onValueChange={(next) => {
            const moneda = MONEDAS.find((opcion) => opcion === next);
            if (moneda) onChange({ moneda });
          }}
        >
          {MONEDAS.map((moneda) => (
            <ToggleGroupItem key={moneda} value={moneda} className="h-11 md:h-10 text-body-sm">
              {moneda}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <UsoCfdiIngresoSelect receptor={receptor} value={value.usoCfdi} onChange={(usoCfdi) => onChange({ usoCfdi })} />
      <div className="space-y-1.5">
        <Label htmlFor="factura-manual-forma-pago">Forma de pago</Label>
        <Select value={value.formaPago} onValueChange={(v) => onChange({ formaPago: v })} disabled={formaFijada}>
          <SelectTrigger id="factura-manual-forma-pago" aria-invalid={!!errorFormaMetodo} aria-describedby={descripcionForma}>
            <SelectValue placeholder="Elige la forma de pago real" />
          </SelectTrigger>
          <SelectContent>
            {FORMAS_PAGO_SAT.filter((f) => value.metodoPago !== "PUE" || f.value !== "99")
              .map((f) => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {formaFijada && <p id="factura-manual-forma-ayuda" className="text-label text-muted-foreground">Con PPD, el sistema fija la forma de pago en 99 - Por definir.</p>}
        {errorFormaMetodo && <p id="factura-manual-forma-error" role="alert" className="text-label text-destructive">{errorFormaMetodo}</p>}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="factura-manual-metodo-pago">Método de pago</Label>
        <Select value={value.metodoPago} onValueChange={(v) => onChange({ metodoPago: v })}>
          <SelectTrigger id="factura-manual-metodo-pago"><SelectValue /></SelectTrigger>
          <SelectContent>
            {METODOS_PAGO_SAT.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="factura-manual-tipo-cambio">{etiquetaTcContraMxn(value.moneda)}</Label>
        <div className="flex gap-1">
          <Input
            id="factura-manual-tipo-cambio"
            name="tipoCambio"
            type="number" inputMode="decimal" step="0.0001" min={0.0001}
            placeholder={TC_PLACEHOLDER_MXN}
            aria-label={etiquetaTcContraMxn(value.moneda)}
            value={value.tipoCambio}
            onChange={(e) => {
              const raw = e.target.value;
              if (raw === "") { onChange({ tipoCambio: 0 }); return; }
              const parsed = Number(raw);
              if (Number.isFinite(parsed) && parsed >= 0) onChange({ tipoCambio: parsed });
            }}
            disabled={!requiereTc}
            className="text-right"
          />
          {requiereTc && (
            <Hint label={`Traer TC DOF Banxico (${value.moneda}/MXN)`}>
              <span className="inline-flex" tabIndex={traerTc.isPending ? 0 : undefined}>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0 px-2"
                  onClick={() => traerTc.mutate()}
                  disabled={traerTc.isPending}
                  aria-label={`Traer TC DOF Banxico (${value.moneda}/MXN)`}
                >
                  {traerTc.isPending
                    ? <Loader2 className="h-4 w-4 animate-spin" />
                    : <RefreshCcw className="h-4 w-4" />}
                </Button>
              </span>
            </Hint>
          )}
        </div>
        {requiereTc && (
          <p className="text-label text-muted-foreground">
            {ayudaTcContraMxn(value.moneda) ? `${ayudaTcContraMxn(value.moneda)} ` : ""}
            Al guardar, el sistema fija el tipo de cambio DOF de la fecha de emisión:
            el valor capturado puede ser reemplazado.
          </p>
        )}

      </div>
    </div>
  );
}
