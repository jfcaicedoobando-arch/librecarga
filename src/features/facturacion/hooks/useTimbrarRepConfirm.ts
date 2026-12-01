import { useState } from "react";
import type { usePagosFactura } from "@/features/facturacion/hooks/usePagosFactura";
import type { useTimbrarRep } from "@/features/facturacion/hooks/useTimbrarRep";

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
    try { await timbrarRep.mutateAsync(pago.id); setOpen(false); } catch { /* el hook notifica */ }
  };
  return { open, setOpen, solicitar, confirmar };
}
