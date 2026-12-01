import { FilePlus2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { formatDate } from "@/lib/formatters";
import { estatusDeFila } from "@/features/bandejas/hooks/useCxpPorCapturarFilters";
import type { CxpPorCapturarRow } from "@/features/bandejas/services/bandejas";
import { CxpAvanceCaptura } from "./CxpAvanceCaptura";
import { referenciaCxpEmbarque } from "../domain/cxpReferenciaEmbarque";

const CAPTURA_STATUS: Record<"sin" | "parcial" | "completo", string> = {
  sin: "Sin captura",
  parcial: "Parcial",
  completo: "Completo",
};

interface Props {
  row: CxpPorCapturarRow;
  onCapturar?: (row: CxpPorCapturarRow) => void;
}

export function CxpPorCapturarMobileCard({ row, onCapturar }: Props) {
  const estatus = estatusDeFila(row) as "sin" | "parcial" | "completo";
  const ref = referenciaCxpEmbarque(row);
  return (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="font-mono font-semibold text-body">{ref}</div>
          <div className="text-body-sm text-muted-foreground truncate">{row.cliente_nombre ?? "—"}</div>
        </div>
        <StatusBadge domain="captura_cxp" status={CAPTURA_STATUS[estatus]} />
      </div>
      <CxpAvanceCaptura row={row} />
      <div className="flex items-center justify-between gap-2 pt-1 border-t text-label text-muted-foreground">
        <span>
          {row.facturas_capturadas} factura{row.facturas_capturadas === 1 ? "" : "s"}
          {row.ultima_factura_fecha ? ` · Última: ${formatDate(row.ultima_factura_fecha)}` : ""}
        </span>
        {onCapturar && (
          <Button
            size="sm"
            variant="outline"
            onClick={(e) => { e.stopPropagation(); onCapturar(row); }}
            aria-label={`Capturar factura del embarque ${ref}`}
          >
            <FilePlus2 className="h-3.5 w-3.5 mr-1" /> Capturar
          </Button>
        )}
      </div>
    </div>
  );
}
