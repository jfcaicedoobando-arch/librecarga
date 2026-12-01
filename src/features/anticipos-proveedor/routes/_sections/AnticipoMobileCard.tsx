import { Ban, Link2, MoreHorizontal, Ship, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MoneyCell } from "@/components/shared/MoneyCell";
import { ToneBadge } from "@/components/shared/ToneBadge";
import { formatCurrency } from "@/lib/formatters";
import { formatDate } from "@/lib/formatters/dates";
import type { AnticipoProveedorRow } from "../../hooks/useAnticiposProveedor";

interface Props {
  row: AnticipoProveedorRow;
  canEditFinance: boolean;
  onAplicar: (row: AnticipoProveedorRow) => void;
  onCancelar: (row: AnticipoProveedorRow) => void;
  onDevolver: (row: AnticipoProveedorRow) => void;
  onVincularEmbarque: (row: AnticipoProveedorRow) => void;
}

function estadoBadge(estado: string) {
  if (estado === "disponible") return <ToneBadge tone="success">Disponible</ToneBadge>;
  if (estado === "aplicado_parcial") return <ToneBadge tone="warning">Parcial</ToneBadge>;
  if (estado === "aplicado_total") return <ToneBadge tone="neutral">Aplicado</ToneBadge>;
  if (estado === "cancelado") return <ToneBadge tone="destructive">Cancelado</ToneBadge>;
  if (estado === "devuelto") return <ToneBadge tone="warning">Devuelto</ToneBadge>;
  return <ToneBadge tone="neutral">{estado}</ToneBadge>;
}

export function AnticipoMobileCard({
  row, canEditFinance, onAplicar, onCancelar, onDevolver, onVincularEmbarque,
}: Props) {
  const canApply = row.estado === "disponible" || row.estado === "aplicado_parcial";
  const canCancel = row.estado === "disponible";
  const canDevolver = canApply && row.disponible > 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="font-semibold text-body truncate">{row.proveedor_nombre ?? "—"}</div>
          <div className="text-body-sm text-muted-foreground">
            {formatDate(row.fecha_anticipo)} · {row.embarque_expediente ?? "Sin embarque"}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {estadoBadge(row.estado)}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="min-h-11 min-w-11" aria-label="Acciones del anticipo">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={!canApply || !canEditFinance} onClick={() => onAplicar(row)}>
                <Link2 className="mr-2 h-4 w-4" /> Aplicar
              </DropdownMenuItem>
              <DropdownMenuItem disabled={row.estado === "cancelado" || !canEditFinance} onClick={() => onVincularEmbarque(row)}>
                <Ship className="mr-2 h-4 w-4" /> Vincular embarque
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!canDevolver || !canEditFinance} onClick={() => onDevolver(row)}>
                <Undo2 className="mr-2 h-4 w-4" /> Registrar devolución
              </DropdownMenuItem>
              <DropdownMenuItem className="text-destructive" disabled={!canCancel || !canEditFinance} onClick={() => onCancelar(row)}>
                <Ban className="mr-2 h-4 w-4" /> Anular registro
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 pt-1 border-t">
        <MoneyCell label="Monto" value={formatCurrency(row.monto, row.moneda)} />
        <MoneyCell label="Aplicado" value={formatCurrency(row.aplicado, row.moneda)} />
        <MoneyCell label="Disponible" value={formatCurrency(row.disponible, row.moneda)} highlight className="text-right" />
      </div>
    </div>
  );
}
