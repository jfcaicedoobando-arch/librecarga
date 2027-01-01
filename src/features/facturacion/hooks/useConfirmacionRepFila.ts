import { useState, type MouseEvent } from "react";
import { RepYaTimbradoError } from "@/features/facturacion/services/repFacturapi";
import { TimbradoRecuperacionError } from "@/features/facturacion/services/timbradoRecuperacion";
import type { useTimbrarRep } from "./useTimbrarRep";

export function useConfirmacionRepFila(
  pagoId: string, facturapiRepId: string | null | undefined, repTimbrado: boolean,
  puedeMutar: boolean, timbrar: ReturnType<typeof useTimbrarRep>,
) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pagoPorVerificar, setPagoPorVerificar] = useState<string | null>(null);
  const requiereRecuperar = facturapiRepId?.startsWith("PENDING:") || (pagoPorVerificar === pagoId && !repTimbrado);
  const puedeTimbrar = puedeMutar && !requiereRecuperar && !timbrar.isPending;
  const solicitarTimbrado = (event: MouseEvent) => {
    event.stopPropagation();
    if (puedeTimbrar) setConfirmOpen(true);
  };
  const confirmarTimbrado = async () => {
    if (!puedeTimbrar) return;
    try {
      await timbrar.mutateAsync(pagoId);
      setConfirmOpen(false);
    } catch (error) {
      if (error instanceof TimbradoRecuperacionError || (error instanceof RepYaTimbradoError && error.claimPendiente)) {
        setPagoPorVerificar(pagoId);
        setConfirmOpen(false);
      }
    }
  };
  return { confirmOpen, setConfirmOpen, requiereRecuperar, solicitarTimbrado, confirmarTimbrado,
    confirmarLiberacion: () => { setPagoPorVerificar(null); setConfirmOpen(false); } };
}
