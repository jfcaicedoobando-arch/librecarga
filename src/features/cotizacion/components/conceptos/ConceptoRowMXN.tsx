import { memo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Trash2, StickyNote } from "lucide-react";

import type { ConceptoVentaCotizacion } from "@/features/cotizacion/hooks";
import { formatCurrency, formatNumber } from "@/lib/formatters";
import { calcularIVA, resolverTasaConcepto, subtotalLinea } from "@/lib/financial/financialUtils";
import { UnidadMedidaSelect } from "./UnidadMedidaSelect";
import { ConceptoDescripcionSelector } from "./ConceptoDescripcionSelector";
import { CONCEPTO_GRID_MXN, CONCEPTO_SOLO_XL } from "./columnasConcepto";
import { TratamientoIvaFila } from "./TratamientoIvaFila";
import { useNumericField } from "@/features/cotizacion/hooks/useNumericField";
import { parseCantidad } from "@/features/cotizacion/utils/parseInputNumero";
import { cn } from "@/lib/utils";

interface ConceptoRowMXNProps {
  concepto: ConceptoVentaCotizacion;
  index: number;
  total: number;
  actualizar: (index: number, campo: string, valor: string | number | boolean) => void;
  eliminar: (index: number) => void;
  tasaIva: number;
}

/** Formato de presentación del campo de dinero (sin prefijo de moneda). */
const formatoMonto = (n: number) => formatNumber(n, { decimals: 2 });

/**
 * VIS-CE-251-07 (R257-01/02): Cant./P. Unitario se capturan con
 * `useNumericField` (texto crudo con foco, confirmación en blur) para que
 * `1.5` no se convierta en `15`. La tasa de IVA por línea se resuelve con
 * `resolverTasaConcepto` y se escribe UNA sola vez (`tasa_iva_aplicada`): el
 * hook deriva `aplica_iva`, así elegir 8% ya no lo reemplaza la tasa general.
 *
 * v13.823.286: el renglón adopta la MISMA estructura de una línea que el de
 * USD. Subtotal e IVA son columnas calculadas y sólo se muestran desde `xl`
 * (en pantallas medianas se leen en el pie de la sección), igual que el paso 2.
 */
export const ConceptoRowMXN = memo(function ConceptoRowMXN({
  concepto: c, index: i, total, actualizar, eliminar, tasaIva,
}: ConceptoRowMXNProps) {
  const cantidad = useNumericField(c.cantidad, (n) => actualizar(i, "cantidad", n), { parse: parseCantidad, fallback: 1 });
  const precio = useNumericField(c.precio_unitario, (n) => actualizar(i, "precio_unitario", n), {
    formatDisplay: formatoMonto,
  });
  const subtotal = subtotalLinea(c.cantidad, c.precio_unitario);
  const tasaFila = resolverTasaConcepto(c, tasaIva);
  const iva = calcularIVA(subtotal, tasaFila);
  // Notas a demanda (mismo patrón que el paso 2): la lista deja de ser altísima.
  const [notasAbiertas, setNotasAbiertas] = useState(false);
  // Cerradas por defecto: el icono resaltado indica que hay nota guardada.
  const mostrarNotas = notasAbiertas;

  return (
    <div className={cn("rounded-md px-1 py-1", tasaFila > 0 && "bg-warning/5")}>
      <div className={CONCEPTO_GRID_MXN}>
        <div className="min-w-0 col-span-2 sm:col-span-3 lg:col-span-1">
          {i === 0 && <Label size="sm">Concepto</Label>}
          <ConceptoDescripcionSelector descripcion={c.descripcion} index={i} actualizar={actualizar} />
        </div>
        <div className="min-w-0">
          {i === 0 && <Label size="sm">Unidad</Label>}
          <UnidadMedidaSelect value={c.unidad_medida} onChange={(v) => actualizar(i, 'unidad_medida', v)} />
        </div>
        <div className="min-w-0">
          {i === 0 && <Label htmlFor={`concepto-mxn-cantidad-${i}`} size="sm">Cant.</Label>}
          <Input
            id={`concepto-mxn-cantidad-${i}`}
            type="text"
            inputMode="decimal"
            {...cantidad}
            placeholder="1"
            aria-label="Cantidad"
            className="text-right tabular-nums"
          />
        </div>
        <div className="min-w-0">
          {i === 0 && <Label htmlFor={`concepto-mxn-precio-${i}`} size="sm">Venta unit.</Label>}
          <Input
            id={`concepto-mxn-precio-${i}`}
            type="text"
            inputMode="decimal"
            {...precio}
            placeholder="0.00"
            aria-label="Precio unitario"
            className="text-right tabular-nums"
          />
        </div>
        <div className="min-w-0">
          {i === 0 && <Label size="sm">IVA</Label>}
          <TratamientoIvaFila
            tipoIva={c.tipo_iva}
            onTipoIvaChange={(tipo) => actualizar(i, "tipo_iva", tipo)}
          />
        </div>

        <div className={CONCEPTO_SOLO_XL}>
          {i === 0 && <Label htmlFor={`concepto-mxn-subtotal-${i}`} size="sm">Subtotal</Label>}
          <Input id={`concepto-mxn-subtotal-${i}`} value={formatCurrency(subtotal, 'MXN')} readOnly aria-label="Subtotal" className="bg-muted tabular-nums text-right" />
        </div>
        <div className={CONCEPTO_SOLO_XL}>
          {i === 0 && <Label htmlFor={`concepto-mxn-iva-${i}`} size="sm">IVA</Label>}
          <Input id={`concepto-mxn-iva-${i}`} value={formatCurrency(iva, 'MXN')} readOnly aria-label="IVA" className="bg-muted tabular-nums text-right" />
        </div>
        <div className="min-w-0">
          {i === 0 && <Label htmlFor={`concepto-mxn-total-${i}`} size="sm">Venta total</Label>}
          <Input id={`concepto-mxn-total-${i}`} value={formatCurrency(c.total, 'MXN')} readOnly aria-label="Total" className="bg-muted tabular-nums text-right" />
        </div>
        <div className="flex items-center justify-end gap-1">
          {i === 0 && <Label size="sm">&nbsp;</Label>}
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9"
            aria-label={mostrarNotas ? "Ocultar notas" : "Agregar notas"}
            aria-expanded={mostrarNotas}
            onClick={() => setNotasAbiertas((v) => !v)}
          >
            <StickyNote className={`size-4 ${c.notas ? "text-primary" : "text-muted-foreground"}`} />
          </Button>
          <Button variant="ghost" size="icon" className="h-9 w-9" onClick={() => eliminar(i)} disabled={total <= 1} aria-label="Eliminar concepto">
            <Trash2 className="size-4 text-destructive" />
          </Button>
        </div>
      </div>
      {mostrarNotas && (
        <div className="mt-2">
          <Label htmlFor={`concepto-mxn-notas-${i}`} className="sr-only">Notas del concepto</Label>
          <Textarea
            id={`concepto-mxn-notas-${i}`}
            value={c.notas ?? ''}
            onChange={(e) => actualizar(i, "notas", e.target.value)}
            placeholder="Notas (opcional)"
            className="min-h-9 h-9 py-2 text-body-sm resize-y"
            rows={1}
          />
        </div>
      )}
    </div>
  );
});
