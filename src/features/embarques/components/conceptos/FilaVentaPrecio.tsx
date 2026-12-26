/**
 * Fila individual de "Concepto de Venta" del wizard de embarques.
 * Extraída de `StepCostosPrecios.tsx` en 12.61.18 (Sprint 2.1, Power-of-10 #1).
 */
import { AlertTriangle, Trash2 } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { NumericInput } from "@/components/shared/NumericInput";
import { SelectContenedorConcepto } from "@/features/embarques/components/conceptos/SelectContenedorConcepto";
import { ConceptoCatalogoSelect } from "@/features/embarques/components/conceptos/ConceptoCatalogoSelect";
import { PricingField } from "./PricingField";
import type { ConceptoVentaLocal as ConceptoVentaRow } from "@/types/concepto";
import { SelectTratamientoIva } from "@/features/embarques/components/conceptos/SelectTratamientoIva";
import { ventaBloqueada, MOTIVO_VENTA_BLOQUEADA } from "@/features/embarques/domain/conceptoBloqueado";

interface Props {
  venta: ConceptoVentaRow;
  totalUSD: number;
  esMixta: boolean;
  cols: string;
  showContenedorCol: boolean;
  embarqueId?: string;
  tcUSD: number;
  disableRemove: boolean;
  update: (id: number, field: keyof ConceptoVentaRow, value: string | number | boolean | null) => void;
  remove: (id: number) => void;
}

export function FilaVentaPrecio({
  venta, totalUSD, esMixta, cols, showContenedorCol,
  embarqueId, tcUSD, disableRemove, update, remove,
}: Props) {
  // Los conceptos ya facturados son descartados por la RPC de guardado, así
  // que la fila se muestra en sólo lectura en vez de aceptar cambios que se
  // perderían en silencio.
  const bloqueado = ventaBloqueada(venta.estadoFacturacion);
  return (
    // `[&>*]:min-w-0` (VIS-CE-251-01): deja que cada celda se encoja con la
    // rejilla `minmax(0,1fr)` del padre en lugar de desbordar el card.
    <div role="group" aria-label={`Venta: ${venta.concepto || "sin concepto"}`}
      className={`grid grid-cols-2 ${cols} gap-3 items-end rounded-lg border p-3 lg:gap-2 lg:items-center lg:border-0 lg:p-0 [&>*]:min-w-0`}>
      {bloqueado && <span className="sr-only">{MOTIVO_VENTA_BLOQUEADA}</span>}
      <PricingField label="Concepto y tratamiento de IVA" className="col-span-2 lg:col-span-1">
      <div className="flex flex-col gap-1">
      <ConceptoCatalogoSelect
        value={venta.concepto}
        disabled={bloqueado}
        onChange={v => update(venta.id, 'concepto', v)}
        onSelectFiscal={f => {
          // R179-01: el IVA elegido en el catálogo ya no se descarta; viaja al
          // estado local y de ahí al payload/persistencia.
          update(venta.id, 'aplicaIva', f.aplicaIva);
          update(venta.id, 'tasaIva', f.tasaIva);
          // SAT 01: el tratamiento explícito también se conserva, para no
          // degradar "No objeto de impuesto" a exento aguas abajo.
          update(venta.id, 'tipoIva', f.tipoIva);
        }}
      />
      {/* Clasificación explícita para líneas heredadas "Por definir". */}
      <SelectTratamientoIva
        tipoIva={venta.tipoIva}
        aplicaIva={venta.aplicaIva}
        tasaIva={venta.tasaIva}
        disabled={bloqueado}
        onChange={c => {
          update(venta.id, 'tipoIva', c.tipoIva);
          update(venta.id, 'tasaIva', c.tasaIva);
          update(venta.id, 'aplicaIva', c.aplicaIva);
        }}
      />
      </div>
      </PricingField>
      <PricingField label="Cantidad">
      <NumericInput value={venta.cantidad} disabled={bloqueado} onChange={n => update(venta.id, 'cantidad', n)} className="text-body h-10" aria-label="Cantidad venta" />
      </PricingField>
      {/* R219-UI-01: el campo es el precio UNITARIO; el subtotal de la fila se
          muestra en la columna "Total USD" ya multiplicado por la cantidad. */}
      <PricingField label="Precio unitario (sin IVA)">
      <NumericInput decimals value={venta.precioUnitario} disabled={bloqueado} onChange={n => update(venta.id, 'precioUnitario', n)} className="text-body h-10" aria-label="Precio unitario venta (sin IVA)" />
      </PricingField>
      <PricingField label="Moneda">
      <Select value={venta.moneda} disabled={bloqueado} onValueChange={v => update(venta.id, 'moneda', v)}>
        <SelectTrigger className="text-body" aria-label="Moneda de venta"><SelectValue /></SelectTrigger>
        {/* Ola 2 · A (YAGNI): la venta sólo se factura en MXN o USD. EUR sigue
            disponible en costos/CxP, pero aquí terminaba facturándose en $0. */}
        <SelectContent><SelectItem value="MXN">MXN</SelectItem><SelectItem value="USD">USD</SelectItem></SelectContent>
      </Select>
      </PricingField>
      {showContenedorCol && embarqueId && (
        <PricingField label="Contenedor" className="col-span-2 lg:col-span-1">
        <SelectContenedorConcepto
          embarqueId={embarqueId}
          value={venta.contenedorId ?? null}
          disabled={bloqueado}
          onChange={v => update(venta.id, 'contenedorId', v)}
          className="text-body"
        />
        </PricingField>
      )}
      <PricingField label="Total USD">
      <div className="flex items-center gap-1">
        <Input
          readOnly
          aria-label="Total en USD de la venta (cantidad × precio unitario)"
          value={formatCurrency(totalUSD, 'USD')}
          className={`text-body bg-muted font-semibold tabular-nums ${esMixta ? 'text-warning border-warning/60' : ''}`}
          data-testid={esMixta ? 'fila-mixta-venta' : undefined}
        />
        {esMixta && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span tabIndex={0} role="img" aria-label="Conversión FX aplicada" className="inline-flex shrink-0 rounded focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
                <AlertTriangle className="h-4 w-4 text-warning" aria-hidden />
              </span>
            </TooltipTrigger>
            <TooltipContent>
              Conv. {venta.moneda}→USD @ TC {tcUSD}
            </TooltipContent>
          </Tooltip>
        )}
      </div>
      </PricingField>
      <Button variant="ghost" size="icon" className="col-span-2 justify-self-end min-h-11 min-w-11 lg:col-span-1 lg:h-8 lg:w-8 lg:min-h-0 lg:min-w-0" onClick={() => remove(venta.id)} disabled={disableRemove || bloqueado} aria-label="Eliminar concepto de venta">
        <Trash2 className="h-4 w-4 text-destructive" />
      </Button>
    </div>
  );
}
