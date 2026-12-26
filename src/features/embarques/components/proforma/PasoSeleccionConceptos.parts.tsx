import type { ConceptoVentaFacturacion as ConceptoVenta } from "@/features/embarques/types/embarque";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatCurrency, formatPercent } from "@/lib/formatters";
import { TratamientoIvaProforma } from "./TratamientoIvaProforma";
import type { TotalesProforma } from "./PasoSeleccionConceptos";



interface ConceptoRowProps {
  c: ConceptoVenta;
  isSelected: boolean;
  ivaActivo: boolean;
  contLabel: string | null;
  showGeneralBadge: boolean;
  onToggle: (id: string) => void;
}

export function ConceptoRow({
  c, isSelected, ivaActivo, contLabel, showGeneralBadge, onToggle,
}: ConceptoRowProps) {
  const sub = Number(c.cantidad) * Number(c.precio_unitario);
  return (
    <div className="flex items-start gap-3 p-3 hover:bg-muted/30">
      <Checkbox
        checked={isSelected}
        onCheckedChange={() => onToggle(c.id)}
        aria-label={`Seleccionar ${c.descripcion}`}
        className="mt-1"
      />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-medium text-body">{c.descripcion}</span>
          <Badge variant="outline" className="text-body-sm">{c.moneda}</Badge>
          {contLabel && (
            <Badge variant="secondary" className="text-body-sm">Cont. {contLabel}</Badge>
          )}
          {showGeneralBadge && (
            <Badge variant="outline" className="text-body-sm text-muted-foreground">General</Badge>
          )}
        </div>
        <div className="text-body-sm text-muted-foreground mt-0.5 tabular-nums">
          {c.cantidad} × {formatCurrency(Number(c.precio_unitario), c.moneda)} = {formatCurrency(sub, c.moneda)}
        </div>
      </div>
      <div className="flex flex-col items-end gap-1 shrink-0">
        <TratamientoIvaProforma concepto={c} ivaActivo={ivaActivo} />
      </div>
    </div>
  );
}

interface TotalesProps {
  totales: TotalesProforma;
  tasaIva: number;
  seleccionadosVisibles: number;
  /** Etiqueta de la(s) tasa(s) reales de las filas MXN seleccionadas. */
  etiquetaIvaMxn?: string;
}

export function TotalesProformaBox({ totales, tasaIva, seleccionadosVisibles, etiquetaIvaMxn }: TotalesProps) {
  return (
    <div className="rounded-md border-2 border-primary/30 bg-primary/5 p-4 space-y-2">
      <SectionHeading as="h3" variant="subsection" className="mb-2">Totales de la proforma</SectionHeading>
      {totales.subtotal_usd > 0 && (
        <div className="space-y-1 text-body tabular-nums">
          <div className="flex justify-between"><span>Subtotal USD:</span><span>{formatCurrency(totales.subtotal_usd, "USD")}</span></div>
          {totales.iva_usd > 0 && (
            <div className="flex justify-between text-muted-foreground"><span>IVA USD:</span><span>{formatCurrency(totales.iva_usd, "USD")}</span></div>
          )}
          <div className="flex justify-between font-bold text-card-title pt-1 border-t"><span>Total USD:</span><span>{formatCurrency(totales.total_usd, "USD")}</span></div>
        </div>
      )}
      {totales.subtotal_mxn > 0 && (
        <div className={`space-y-1 text-body tabular-nums ${totales.subtotal_usd > 0 ? "mt-3 pt-3 border-t" : ""}`}>
          <div className="flex justify-between"><span>Subtotal MXN:</span><span>{formatCurrency(totales.subtotal_mxn, "MXN")}</span></div>
          <div className="flex justify-between text-muted-foreground"><span>IVA ({etiquetaIvaMxn ?? formatPercent(tasaIva * 100, 0)}) MXN:</span><span>{formatCurrency(totales.iva_mxn, "MXN")}</span></div>
          <div className="flex justify-between font-bold text-card-title pt-1 border-t"><span>Total MXN:</span><span>{formatCurrency(totales.total_mxn, "MXN")}</span></div>
        </div>
      )}
      {seleccionadosVisibles === 0 && (
        <p className="text-body text-muted-foreground text-center py-2">Selecciona al menos un concepto</p>
      )}
    </div>
  );
}

interface FooterFieldsProps {
  notas: string;
  onNotasChange: (v: string) => void;
}

export function ProformaFooterFields({ notas, onNotasChange }: FooterFieldsProps) {
  return (
    <div>
      <Label htmlFor="notas" className="text-body">Notas (opcional)</Label>
      <Textarea
        id="notas"
        value={notas}
        onChange={(e) => onNotasChange(e.target.value)}
        placeholder="Notas adicionales para esta proforma…"
        rows={2}
        className="mt-1"
      />
    </div>
  );
}
