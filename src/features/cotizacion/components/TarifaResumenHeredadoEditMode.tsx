/**
 * Modo "Editar manual" de TarifaResumenHeredado. Extraído para mantener
 * el componente padre ≤200 líneas (Power of 10).
 */
import { useId } from "react";
import { useFormContext } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { marcarOverride, OPTS } from "./seccionRuta/overrideHelpers";
import type { CotizacionFormValues } from "@/features/cotizacion/types";

export interface EditModeProps {
  form: ReturnType<typeof useFormContext<CotizacionFormValues>>;
  tipoEmbarque: string | undefined;
  transito: number | undefined;
  frecuencia: string | undefined;
  diasLibres: number | undefined;
  diasAlmacenaje: number | undefined;
  override: Record<string, unknown>;
}

export default function TarifaResumenHeredadoEditMode({
  form, tipoEmbarque, transito, frecuencia, diasLibres, diasAlmacenaje, override,
}: EditModeProps) {
  const { watch, setValue } = form;
  const baseId = useId();
  const esFCL = tipoEmbarque === "FCL";
  const esLCL = tipoEmbarque === "LCL";

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-body">
      <div className="space-y-1">
        <Label htmlFor={`${baseId}-transito`} size="sm" className="text-muted-foreground">Tiempo de tránsito (días)</Label>
        <Input
          id={`${baseId}-transito`}
          type="number" min={0}
          value={transito ?? ""}
          onChange={e => { marcarOverride(form, "tiempoTransitoDias"); setValue("tiempoTransitoDias", e.target.value ? Number(e.target.value) : undefined, OPTS); }}
          aria-label="Tiempo de tránsito en días"
        />
        {Boolean(override.tiempoTransitoDias) && <span className="text-body-sm text-warning">Sobreescrito manualmente</span>}
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${baseId}-frecuencia`} size="sm" className="text-muted-foreground">Frecuencia</Label>
        <Select value={frecuencia ?? ""} onValueChange={v => { marcarOverride(form, "frecuencia"); setValue("frecuencia", v, OPTS); }}>
          <SelectTrigger id={`${baseId}-frecuencia`}><SelectValue placeholder="Seleccionar" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="Diaria">Diaria</SelectItem>
            <SelectItem value="Semanal">Semanal</SelectItem>
            <SelectItem value="Quincenal">Quincenal</SelectItem>
            <SelectItem value="Mensual">Mensual</SelectItem>
            <SelectItem value="Bajo demanda">Bajo demanda</SelectItem>
          </SelectContent>
        </Select>
        {Boolean(override.frecuencia) && <span className="text-body-sm text-warning">Sobreescrito manualmente</span>}
      </div>
      {esFCL && (
        <div className="space-y-1">
          <Label htmlFor={`${baseId}-dias-libres`} size="sm" className="text-muted-foreground">Días libres en destino (demoras)</Label>
          <Input
            id={`${baseId}-dias-libres`}
            type="number" min={0}
            value={diasLibres ?? ""}
            onChange={e => { marcarOverride(form, "diasLibresDestino"); setValue("diasLibresDestino", Number(e.target.value), OPTS); }}
            aria-label="Días libres en destino"
          />
          {Boolean(override.diasLibresDestino) && <span className="text-body-sm text-warning">Sobreescrito manualmente</span>}
        </div>
      )}
      {esLCL && (
        <div className="space-y-1">
          <Label htmlFor={`${baseId}-almacenaje`} size="sm" className="text-muted-foreground">Días libres de almacenaje</Label>
          <Input
            id={`${baseId}-almacenaje`}
            type="number" min={0}
            value={diasAlmacenaje ?? ""}
            onChange={e => { marcarOverride(form, "diasAlmacenaje"); setValue("diasAlmacenaje", Number(e.target.value), OPTS); }}
            aria-label="Días libres de almacenaje"
          />
          {Boolean(override.diasAlmacenaje) && <span className="text-body-sm text-warning">Sobreescrito manualmente</span>}
        </div>
      )}
      {esFCL && (
        <div className="space-y-1">
          <Label htmlFor={`${baseId}-carta`} size="sm" className="text-muted-foreground">Carta garantía</Label>
          <Select value={watch("cartaGarantia") ? "si" : "no"} onValueChange={v => { marcarOverride(form, "cartaGarantia"); setValue("cartaGarantia", v === "si", OPTS); }}>
            <SelectTrigger id={`${baseId}-carta`}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="si">Sí</SelectItem>
              <SelectItem value="no">No</SelectItem>
            </SelectContent>
          </Select>
          {Boolean(override.cartaGarantia) && <span className="text-body-sm text-warning">Sobreescrito manualmente</span>}
        </div>
      )}
    </div>
  );
}
