/**
 * Sección "Moneda e importes" del formulario de factura de proveedor.
 * Extraída de FacturaProveedorFormFields para respetar el límite de 200 líneas.
 */
import { Coins, Loader2, RefreshCw } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/shared/Hint";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { NumericInput } from "@/components/shared/NumericInput";

import { FormSection, FieldError, RequiredMark } from "./facturaFormPrimitives";
import type { FacturaFormValues, TcOrigen } from "@/features/cxp/types";
import type { Moneda } from "@/types/db";
import { TcOrigenHint } from "./FacturaProveedorFormFields.hint";

const toNum = (s: string) => (s === "" ? 0 : Number(s) || 0);
const fromNum = (n: number) => (n === 0 ? "" : String(n));

interface MonedaImportesSectionProps {
  values: FacturaFormValues;
  onChange: <K extends keyof FacturaFormValues>(k: K, v: FacturaFormValues[K]) => void;
  errors?: Partial<Record<keyof FacturaFormValues, string>>;
  tcOrigen?: TcOrigen;
  tcFechaAplicada?: string;
  onObtenerDof?: () => void;
  dofLoading?: boolean;
}

export function MonedaImportesSection({
  values,
  onChange,
  errors = {},
  tcOrigen = "vacio",
  tcFechaAplicada,
  onObtenerDof,
  dofLoading = false,
}: MonedaImportesSectionProps) {
  const showTc = values.moneda !== "MXN";

  return (
    <FormSection title="Moneda e importes" icon={<Coins className="h-3.5 w-3.5" />}>
      <div className={`grid grid-cols-1 gap-3 ${showTc ? "sm:grid-cols-2" : ""}`}>
        <div className="space-y-1">
          <Label htmlFor="fp-moneda">Moneda</Label>
          <Select value={values.moneda} onValueChange={(v) => onChange("moneda", v as Moneda)}>
            <SelectTrigger id="fp-moneda"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="MXN">MXN</SelectItem>
              <SelectItem value="USD">USD</SelectItem>
              <SelectItem value="EUR">EUR</SelectItem>
            </SelectContent>
          </Select>
          <FieldError msg={errors.moneda} />
        </div>
        {showTc && (
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="fp-tc">Tipo de cambio a MXN<RequiredMark /></Label>
              {onObtenerDof && (
                <Hint label="Consulta la Publicación DOF Banxico vigente en la fecha de emisión.">
                  <span className="inline-flex">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-label"
                      onClick={onObtenerDof}
                      disabled={dofLoading}
                    >
                      {dofLoading
                        ? <Loader2 className="size-4 mr-1 animate-spin" />
                        : <RefreshCw className="h-3 w-3 mr-1" />}
                      Obtener DOF
                    </Button>
                  </span>
                </Hint>
              )}
            </div>
            <NumericInput
              id="fp-tc"
              value={toNum(values.tc)}
              onChange={(n) => onChange("tc", fromNum(n))}
              decimals
              aria-label="Tipo de cambio a MXN"
              aria-invalid={!!errors.tc}
            />
            <TcOrigenHint origen={tcOrigen} fechaAplicada={tcFechaAplicada} />
            <FieldError msg={errors.tc} />
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="space-y-1">
          <Label htmlFor="fp-subtotal">Subtotal<RequiredMark /></Label>
          <NumericInput id="fp-subtotal" value={toNum(values.subtotal)} onChange={(n) => onChange("subtotal", fromNum(n))} decimals aria-label="Subtotal" aria-invalid={!!errors.subtotal} />
          <FieldError msg={errors.subtotal} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="fp-iva">IVA</Label>
          <NumericInput id="fp-iva" value={toNum(values.iva)} onChange={(n) => onChange("iva", fromNum(n))} decimals aria-label="IVA" aria-invalid={!!errors.iva} />
          <FieldError msg={errors.iva} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="fp-ieps">IEPS</Label>
          <NumericInput id="fp-ieps" value={toNum(values.ieps)} onChange={(n) => onChange("ieps", fromNum(n))} decimals aria-label="IEPS" aria-invalid={!!errors.ieps} />
          <FieldError msg={errors.ieps} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="fp-retenciones">Retenciones</Label>
          <NumericInput id="fp-retenciones" value={toNum(values.retenciones)} onChange={(n) => onChange("retenciones", fromNum(n))} decimals aria-label="Retenciones" aria-invalid={!!errors.retenciones} />
          <FieldError msg={errors.retenciones} />
        </div>
      </div>
    </FormSection>
  );
}
