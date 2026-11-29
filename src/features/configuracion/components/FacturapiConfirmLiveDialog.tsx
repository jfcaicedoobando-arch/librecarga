import { AlertTriangle } from "lucide-react";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  csdCargado: boolean;
  isPending: boolean;
  onConfirm: () => Promise<void>;
}

/**
 * Confirmación explícita al activar el ambiente de Producción en FacturApi,
 * advirtiendo con énfasis cuando el CSD aún no está marcado como cargado.
 */
export function FacturapiConfirmLiveDialog({ open, onOpenChange, csdCargado, isPending, onConfirm }: Props) {
  return (
    <ConfirmActionDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !isPending) onOpenChange(false);
      }}
      title="¿Activar ambiente de Producción?"
      titleIcon={!csdCargado ? <AlertTriangle className="h-5 w-5 text-destructive" /> : undefined}
      titleDestructive={!csdCargado}
      variant={!csdCargado ? "destructive" : "default"}
      confirmLabel="Sí, activar Producción"
      isPending={isPending}
      onConfirm={onConfirm}
      description={
        <div className="space-y-2">
          <p>Al activar Producción, los timbrados emitirán CFDI reales ante el SAT y consumirán folios.</p>
          {!csdCargado && (
            <p className="rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-body-sm font-medium text-destructive">
              Advertencia: el CSD aún no está marcado como cargado en FacturApi. Sin CSD vigente no podrás timbrar facturas reales.
            </p>
          )}
        </div>
      }
    />
  );
}
