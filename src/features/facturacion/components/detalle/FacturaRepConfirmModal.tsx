import { DialogConfirmarTimbradoRapido } from "@/features/facturacion/components/DialogConfirmarTimbradoRapido";
import { useAmbienteEmision } from "@/features/facturacion/hooks/useAmbienteEmision";
import type { FacturaDetalle } from "@/features/facturacion/services/detail";
import type { usePagosFactura } from "@/features/facturacion/hooks/usePagosFactura";
import type { useTimbrarRep } from "@/features/facturacion/hooks/useTimbrarRep";

type PagoRep = NonNullable<ReturnType<typeof usePagosFactura>["data"]>[number];
type TimbrarRepMutation = ReturnType<typeof useTimbrarRep>;

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  factura: FacturaDetalle;
  pago: PagoRep | undefined;
  timbrarRep: TimbrarRepMutation;
  onConfirm: () => Promise<void>;
}

function FacturaRepConfirmModalContent({
  onOpenChange, factura, pago, timbrarRep, onConfirm,
}: Omit<Props, "open"> & { pago: PagoRep }) {
  const { data: ambienteEmision } = useAmbienteEmision(factura.organization_id, true);
  return (
    <DialogConfirmarTimbradoRapido
      open
      onOpenChange={(o) => { if (o || !timbrarRep.isPending) onOpenChange(o); }}
      titulo={`Confirmar timbrado de REP · ${factura.numero}`}
      ambiente={ambienteEmision ?? factura.ambiente}
      cliente={factura.cliente_nombre}
      rfc={factura.rfc_cliente}
      total={Number(pago.monto ?? 0)}
      moneda={pago.moneda ?? factura.moneda}
      confirmLabel="Timbrar REP"
      isPending={timbrarRep.isPending}
      onConfirm={onConfirm}
    />
  );
}

export function PagoRepConfirmDialog({
  organizationId,
  repCancelado,
  clienteNombre,
  rfcCliente,
  monto,
  moneda,
  isPending,
  onClose,
  onConfirm,
}: {
  organizationId?: string | null;
  repCancelado: boolean;
  clienteNombre?: string | null;
  rfcCliente?: string | null;
  monto?: number | null;
  moneda?: string | null;
  isPending: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const { data: ambiente } = useAmbienteEmision(organizationId, true);
  return (
    <DialogConfirmarTimbradoRapido
      open
      onOpenChange={(o) => { if (!o && !isPending) onClose(); }}
      titulo={repCancelado ? "Confirmar re-timbrado de REP" : "Reintentar timbrado de REP"}
      ambiente={ambiente}
      cliente={clienteNombre ?? "Cliente"}
      rfc={rfcCliente}
      total={monto ?? 0}
      moneda={moneda ?? "MXN"}
      confirmLabel={repCancelado ? "Re-timbrar REP" : "Timbrar REP"}
      isPending={isPending}
      onConfirm={onConfirm}
    />
  );
}

export function FacturaRepConfirmModal({
  open, onOpenChange, factura, pago, timbrarRep, onConfirm,
}: Props) {
  if (!open || !pago) return null;
  return (
    <FacturaRepConfirmModalContent
      onOpenChange={onOpenChange}
      factura={factura}
      pago={pago}
      timbrarRep={timbrarRep}
      onConfirm={onConfirm}
    />
  );
}
