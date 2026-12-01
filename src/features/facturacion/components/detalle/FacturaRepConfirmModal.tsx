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

export function FacturaRepConfirmModal({
  open, onOpenChange, factura, pago, timbrarRep, onConfirm,
}: Props) {
  const { data: ambienteEmision } = useAmbienteEmision(factura.organization_id, open);
  if (!pago) return null;
  return (
    <DialogConfirmarTimbradoRapido
      open={open}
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
