import { BaseNcProveedorFields } from "./BaseNcProveedorFields";
import { FormField } from "@/components/shared/FormField";
import { Input } from "@/components/ui/input";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { hoyMx } from "@/lib/date/mx";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { CargaXmlNcSection } from "./CargaXmlNcSection";
import type {
  MotivoNotaCreditoProveedor as MotivoNC,
  MonedaNotaCreditoProveedor as MonedaNC,
} from "@/features/cxp/types";
import type { CfdiParsedResponse } from "@/features/cxp/services";

const MOTIVOS: { value: MotivoNC; label: string }[] = [
  { value: "Devolucion", label: "Devolución" },
  { value: "Bonificacion", label: "Bonificación" },
  { value: "Descuento", label: "Descuento" },
  { value: "ErrorFacturacion", label: "Error de facturación" },
  { value: "Cancelacion", label: "Cancelación" },
  { value: "Otro", label: "Otro" },
];

/** Captura por XML vs manual. */
interface OrigenNc {
  mode: "manual" | "cfdi";
  facturaId: string;
  onClearCfdi: () => void;
  onModeChange: (mode: "manual" | "cfdi") => void;
  parsedCfdi: CfdiParsedResponse | null;
  onCfdiParsed: (data: CfdiParsedResponse, files: { xml: File; pdf: File | null }) => void | boolean;
}

/** Datos base de la nota de crédito. */
interface DatosNc {
  folio: string;
  onFolioChange: (v: string) => void;
  fecha: string;
  onFechaChange: (v: string) => void;
  onFechaInvalidChange?: (invalid: boolean) => void;
  subtotal: string;
  onSubtotalChange: (v: string) => void;
  monto: string;
  onMontoChange: (v: string) => void;
  motivo: MotivoNC;
  onMotivoChange: (v: MotivoNC) => void;
  descripcion: string;
  onDescripcionChange: (v: string) => void;
}

/** Moneda de la NC y su tipo de cambio contra la factura. */
interface MonedaNcProps {
  monedaFactura: MonedaNC;
  saldoFactura: number;
  moneda: MonedaNC;
  onMonedaChange: (v: MonedaNC) => void;
  tipoCambio: string;
  onTipoCambioChange: (v: string) => void;
}

interface Props {
  origen: OrigenNc;
  datos: DatosNc;
  divisa: MonedaNcProps;
}

const MONEDAS: MonedaNC[] = ["MXN", "USD", "EUR"];

export function NuevaNotaCreditoFormFields({ origen, datos, divisa }: Props) {
  const { mode, onModeChange, parsedCfdi, onCfdiParsed, facturaId, onClearCfdi } = origen;
  const {
    folio, onFolioChange, fecha, onFechaChange, onFechaInvalidChange, monto, onMontoChange, subtotal, onSubtotalChange,
    motivo, onMotivoChange, descripcion, onDescripcionChange,
  } = datos;
  const {
    monedaFactura, saldoFactura, moneda, onMonedaChange, tipoCambio, onTipoCambioChange,
  } = divisa;
  const monedaExtranjera = moneda === "MXN" ? monedaFactura : moneda;
  return (
    <div className="space-y-4">
      <ToggleGroup type="single" value={mode} aria-label="Modo de captura de la nota"
        className="flex flex-wrap border-b pb-3" onValueChange={(next) => {
          if ((next === "manual" || next === "cfdi") && next !== mode) onModeChange(next);
        }}>
        <ToggleGroupItem value="manual" className="flex-1">Captura manual</ToggleGroupItem>
        <ToggleGroupItem value="cfdi" className="flex-1">Cargar XML CFDI</ToggleGroupItem>
      </ToggleGroup>
      <div>
        {mode === "cfdi" && (
          <CargaXmlNcSection key={facturaId} parsed={parsedCfdi} onParsed={onCfdiParsed} facturaId={facturaId} onClear={onClearCfdi} />
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
          <div className="space-y-1.5">
            <Label htmlFor="nc-folio">Folio NC *</Label>
            <Input id="nc-folio" name="folio" className="font-mono" spellCheck={false} value={folio} onChange={(e) => onFolioChange(e.target.value)} placeholder="NC-001" />
          </div>
          <FormField label="Fecha" required htmlFor="nc-fecha">
            <DatePickerMx id="nc-fecha" value={fecha} onChange={onFechaChange} onInvalidChange={onFechaInvalidChange} max={hoyMx()} className="w-full" aria-required />
          </FormField>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
          <div className="space-y-1.5">
            <Label htmlFor="nc-monto">Monto *</Label>
            <Input
              id="nc-monto" name="monto" type="number" inputMode="decimal" step="0.01" min="0.01"
              max={moneda === monedaFactura ? saldoFactura : undefined}
              value={monto} onChange={(e) => onMontoChange(e.target.value)} placeholder="0.00"
            />
          </div>
          <FormField label="Moneda de la NC" required className="space-y-1.5">
            <Select value={moneda} onValueChange={(v) => onMonedaChange(v as MonedaNC)}>
              <SelectTrigger aria-required><SelectValue /></SelectTrigger>
              <SelectContent>
                {MONEDAS.map((m) => (
                  <SelectItem key={m} value={m}>
                    {m}{m === monedaFactura ? " (moneda de la factura)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        </div>
        <BaseNcProveedorFields subtotal={subtotal} monto={monto} onChange={onSubtotalChange} />
        {(moneda !== "MXN" || monedaFactura !== "MXN") && (
          <div className="space-y-1.5 mt-3">
            <Label htmlFor="nc-tc">Tipo de cambio (MXN por 1 {monedaExtranjera})</Label>
            <Input
              id="nc-tc" name="tipoCambio" type="text" inputMode="decimal" spellCheck={false}
              value={tipoCambio} onChange={(e) => onTipoCambioChange(e.target.value)}
              placeholder="Ej. 18.5000"
            />
            <p className="text-label text-muted-foreground">
              Valúa la NC en MXN. Si lo dejas vacío se propone el DOF de su fecha; puedes capturar el TC del documento.
            </p>
          </div>
        )}
        <FormField label="Motivo" required className="space-y-1.5 mt-3">
          <Select value={motivo} onValueChange={(v) => onMotivoChange(v as MotivoNC)}>
            <SelectTrigger aria-required><SelectValue /></SelectTrigger>
            <SelectContent>
              {MOTIVOS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </FormField>
        <div className="space-y-1.5 mt-3">
          <Label htmlFor="nc-desc">Descripción</Label>
          <Textarea id="nc-desc" name="descripcion" value={descripcion} onChange={(e) => onDescripcionChange(e.target.value)} rows={3} />
        </div>
      </div>
    </div>
  );
}
