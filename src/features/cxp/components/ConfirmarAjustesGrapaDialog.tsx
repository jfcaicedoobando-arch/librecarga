import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import type { AjustesGrapaPropuesta } from "@/features/cxp/hooks/useConfirmarAjustesGrapaDialog";
import { formatCurrency } from "@/lib/formatters";

export function ConfirmarAjustesGrapaDialog({
  propuesta,
  responder,
}: {
  propuesta: AjustesGrapaPropuesta | null;
  responder: (ok: boolean) => void;
}) {
  if (!propuesta) return null;
  const { ajustes, moneda } = propuesta;
  return (
    <ConfirmActionDialog
      open
      onOpenChange={(open) => { if (!open) responder(false); }}
      size="md"
      title="Confirmar notas de ajuste contable"
      description="La factura supera el costo originalmente comprometido. Se agregarán estas notas de ajuste ligadas a la factura (grapa contable):"
      confirmLabel="Agregar notas de ajuste"
      cancelLabel="No agregar (conservar factura)"
      onConfirm={() => responder(true)}
    >
      <ul className="space-y-1.5 rounded-md border bg-muted/30 p-3 text-body-sm">
        {ajustes.map((a, idx) => (
          <li key={`${a.descripcion}-${idx}`} className="flex items-baseline justify-between gap-3">
            <span className="truncate font-medium">{a.descripcion}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {formatCurrency(a.facturado, moneda)} − {formatCurrency(a.original, moneda)} ={" "}
              <strong className="text-foreground">{formatCurrency(a.monto, moneda)}</strong>
            </span>
          </li>
        ))}
      </ul>
    </ConfirmActionDialog>
  );
}
