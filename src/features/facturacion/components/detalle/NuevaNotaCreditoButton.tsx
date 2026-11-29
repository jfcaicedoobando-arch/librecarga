import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { tieneSaldoMonetario } from "@/lib/financial/toleranciaPago";

export function NuevaNotaCreditoButton({ canEdit, saldo, saldoError, onCrear }: {
  canEdit: boolean;
  saldo: number;
  saldoError?: boolean;
  onCrear: () => void;
}) {
  if (!canEdit) return null;
  if (!saldoError && tieneSaldoMonetario(saldo)) {
    return <Button size="sm" onClick={onCrear}><Plus className="h-3.5 w-3.5 mr-1" /> Nueva</Button>;
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0}>
          <Button size="sm" disabled><Plus className="h-3.5 w-3.5 mr-1" /> Nueva</Button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="left" className="max-w-xs">
        {saldoError
          ? "No pudimos verificar el saldo de la factura (falló la lectura de pagos o notas de crédito). Reintenta desde el aviso superior antes de emitir una nota de crédito."
          : "La factura ya está liquidada. No se pueden emitir notas de crédito sobre facturas sin saldo pendiente."}
      </TooltipContent>
    </Tooltip>
  );
}
