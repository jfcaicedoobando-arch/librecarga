/**
 * Tarjeta móvil de la bandeja /compras/por-pagar.
 * Escaneable por proveedor, folio/expediente, vencimiento, programación y saldo.
 */
import { Badge } from "@/components/ui/badge";
import { MoneyCell } from "@/components/shared/MoneyCell";
import { ToneBadge } from "@/components/shared/ToneBadge";
import { formatCurrency, formatDate, toTitleCase } from "@/lib/formatters";
import type { ChipTone } from "@/lib/ui/badgeTone";
import type { CxpRow } from "@/features/bandejas/routes/_sections/cxpPorPagarColumns";

function toneDiasParaVencer(dias: number): ChipTone {
  if (dias < 0) return "destructive";
  if (dias <= 7) return "warning";
  return "neutral";
}

function textoDias(dias: number): string {
  if (dias < 0) return `${Math.abs(dias)} venc.`;
  if (dias === 0) return "Vence hoy";
  return `${dias}d`;
}

export function CxpPorPagarMobileCard({ row }: { row: CxpRow }) {
  const dias = row.dias_para_vencer ?? 0;
  const pagado = Number(row.pagado ?? 0);

  return (
    <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[minmax(0,1fr)_max-content]">
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="font-semibold text-body truncate">
          {toTitleCase(row.proveedor_nombre ?? "") || "—"}
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body-sm text-muted-foreground">
          <span>
            Folio proveedor: <span className="font-mono break-all text-foreground">{row.folio_proveedor ?? "—"}</span>
          </span>
          {row.expediente && (
            <Badge variant="outline" size="xs" className="font-mono">
              {row.expediente}
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-label text-muted-foreground">
          <span>{row.fecha_vencimiento ? formatDate(row.fecha_vencimiento) : "—"}</span>
          <ToneBadge tone={toneDiasParaVencer(dias)} size="sm">
            {textoDias(dias)}
          </ToneBadge>
          {row.fecha_programada_pago && (
            <ToneBadge tone="info" size="sm">
              Prog. {formatDate(row.fecha_programada_pago)}
            </ToneBadge>
          )}
        </div>
      </div>
      <div className="flex flex-col items-start sm:items-end gap-0.5 sm:shrink-0">
        <MoneyCell
          label="Saldo"
          value={formatCurrency(row.saldo, row.moneda)}
          highlight
          valueClassName="overflow-visible text-clip whitespace-normal break-words"
        />
        {pagado > 0 && (
          <span className="text-label text-muted-foreground tabular-nums">
            Pagado: {formatCurrency(pagado, row.moneda)}
          </span>
        )}
      </div>
    </div>
  );
}
