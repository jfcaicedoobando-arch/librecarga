import { MoneyCell } from "@/components/shared/MoneyCell";
import { CUBETAS_AGING, CUBETA_LABELS_LARGAS } from "@/lib/aging/buckets";
import type { FilaAging } from "@/lib/aging/saldos";
import { formatCurrency } from "@/lib/formatters";

const porAntiguedad = [...CUBETAS_AGING].reverse();

export function AgingMobileCard({ row, nombre }: { row: FilaAging; nombre: string }) {
  const peor = porAntiguedad.find((key) => row[key] > 0) ?? "vigente";
  return (
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="font-semibold text-body truncate">{nombre}</div>
        <div className="text-body-sm text-muted-foreground">
          {row.num_facturas} factura{row.num_facturas === 1 ? "" : "s"}
        </div>
        <div className="text-label text-muted-foreground">
          Cubeta más vencida: {CUBETA_LABELS_LARGAS[peor]}
        </div>
      </div>
      <MoneyCell
        label="Saldo total"
        value={formatCurrency(row.saldo_total, row.moneda)}
        highlight
        className="shrink-0 max-w-[48%]"
      />
    </div>
  );
}
