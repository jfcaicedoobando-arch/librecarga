import { Ban, Ellipsis, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { PagoRow } from "./FacturaPagosTabla";

interface Props {
  pago: PagoRow;
  onEliminar: (id: string) => void;
  onCancelarRep: (pago: PagoRow) => void;
}

export function AccionesPagoFactura({ pago, onEliminar, onCancelarRep }: Props) {
  const estado = (pago.rep_cancellation_status ?? "").toLowerCase();
  const vigente = !!pago.uuid_rep && !pago.rep_cancelado_en && estado !== "accepted";
  const verificando = vigente && ["pending", "verifying"].includes(estado);
  return <div data-no-row-nav className="flex justify-end" onClick={e => e.stopPropagation()}>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Más acciones del pago" className="size-11 md:size-9">
          <Ellipsis aria-hidden className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-w-64">
        {vigente && <DropdownMenuLabel className="font-normal text-muted-foreground">
          {verificando ? "Cancelación en revisión ante el SAT." : "Cancela el REP antes de eliminar el pago."}
        </DropdownMenuLabel>}
        {vigente && !verificando && <DropdownMenuItem className="min-h-11 text-destructive" onSelect={() => onCancelarRep(pago)}>
          <Ban aria-hidden className="size-4" />Cancelar REP ante el SAT
        </DropdownMenuItem>}
        <DropdownMenuItem className="min-h-11 text-destructive" disabled={vigente} onSelect={() => {
          if (!vigente) onEliminar(pago.id);
        }}>
          <Trash2 aria-hidden className="size-4" />Eliminar pago
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </div>;
}
