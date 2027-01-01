import { useState } from "react";
import type { usePagosFactura } from "@/features/facturacion/hooks/usePagosFactura";
import type { useTimbrarRep } from "@/features/facturacion/hooks/useTimbrarRep";
import { esRepYaTimbrado } from "@/features/facturacion/services/repFacturapi";
import { TimbradoRecuperacionError } from "@/features/facturacion/services/timbradoRecuperacion";

type PagoRep = NonNullable<ReturnType<typeof usePagosFactura>["data"]>[number];
type TimbrarRepMutation = ReturnType<typeof useTimbrarRep>;

export function useTimbrarRepConfirm(
  vigente: boolean,
  canEdit: boolean,
  pago: PagoRep | undefined,
  timbrarRep: TimbrarRepMutation,
) {
  const [open, setOpen] = useState(false);
  const puede = vigente && canEdit && Boolean(pago) && !timbrarRep.isPending;
  const solicitar = () => { if (puede) setOpen(true); };
  const confirmar = async () => {
    if (!puede || !pago) return;
    try {
      await timbrarRep.mutateAsync(pago.id);
      setOpen(false);
    } catch (error) {
      if (error instanceof TimbradoRecuperacionError || esRepYaTimbrado(error)) setOpen(false);
    }
  };
  return { open, setOpen, solicitar, confirmar };
}
