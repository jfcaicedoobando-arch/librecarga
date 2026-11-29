/**
 * Confirmación rápida previa al timbrado CFDI (NC, REPs o factura manual).
 * Alinea el resumen visual con `TimbradoResumen` + `AmbienteBadge`.
 */
import { Stamp } from "lucide-react";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { AmbienteBadge } from "@/features/facturacion/components/AmbienteBadge";
import { TimbradoResumen } from "@/features/facturacion/components/TimbradoConfirmacion";
import type { AmbienteEmision } from "@/features/facturacion/hooks/useAmbienteEmision";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  titulo: string;
  descripcion?: string;
  ambiente?: AmbienteEmision;
  cliente: string;
  rfc?: string | null;
  total: number;
  moneda: string;
  confirmLabel?: string;
  isPending?: boolean;
  onConfirm: () => void | Promise<void>;
}

export function DialogConfirmarTimbradoRapido({
  open,
  onOpenChange,
  titulo,
  descripcion = "El timbrado emite un CFDI ante el SAT de forma irreversible.",
  ambiente,
  cliente,
  rfc,
  total,
  moneda,
  confirmLabel = "Timbrar ahora",
  isPending = false,
  onConfirm,
}: Props) {
  if (!open) return null;
  return (
    <ConfirmActionDialog
      open={open}
      onOpenChange={onOpenChange}
      size="md"
      titleIcon={<Stamp className="h-4 w-4" aria-hidden />}
      title={titulo}
      description={descripcion}
      confirmLabel={confirmLabel}
      isPending={isPending}
      onConfirm={onConfirm}
    >
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-body-sm text-muted-foreground">Resumen fiscal del comprobante</span>
          <AmbienteBadge ambiente={ambiente} size="sm" />
        </div>
        <TimbradoResumen ambiente={ambiente} cliente={cliente} rfc={rfc} total={total} moneda={moneda} />
      </div>
    </ConfirmActionDialog>
  );
}
