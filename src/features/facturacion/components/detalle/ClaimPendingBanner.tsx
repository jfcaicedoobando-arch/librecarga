/**
 * ClaimPendingBanner (v13.303.2 / FIX-04.1)
 *
 * Se muestra cuando `facturas.facturapi_id` empieza con `PENDING:<uuid>`. Ese
 * prefijo lo pone `facturapi-emitir` para reclamar la fila; si el edge muere
 * antes del UPDATE final, la factura queda "huérfana": bloqueada para
 * retimbrar y sin `uuid_fiscal`. Este banner permite al usuario invocar
 * `facturapi-recuperar-claim` para reconciliar contra FacturAPI (promover si
 * el CFDI sí se timbró, liberar si no hubo tal).
 *
 * Ola 5 · RG4-4: acepta un `notaCreditoId` opcional para reutilizar el mismo
 * banner en notas de crédito, que reclaman su fila con el mismo patrón
 * PENDING:<uuid> (Ola 4 · N1) y también pueden quedar huérfanas.
 */
import { invalidarTrasTimbrado } from "../../hooks/invalidarTrasTimbrado";
import { useEffect, useState } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/shared/Hint";
import { notifyInfo, notifySuccess } from "@/lib/ui/appFeedback";
import { notifyError } from "@/lib/ui/appFeedback";
import {
  recuperarClaimFactura,
  recuperarClaimNotaCredito,
  type RecuperarClaimResponse,
} from "@/features/facturacion/services/claimPending";
import { useQueryClient } from "@tanstack/react-query";
import { facturas as facturasKeys } from "@/features/facturacion/queryKeys";

interface Props {
  facturaId: string;
  facturapiId: string | null;
  facturapiClaimAt: string | null;
  /** Ola 5 · RG4-4: si se provee, recupera el claim de esta NC en vez del de la factura. */
  notaCreditoId?: string;
  soloLectura?: boolean;
}

const MENSAJES: Record<RecuperarClaimResponse["outcome"], { titulo: string; tono: "success" | "info" | "error" }> = {
  promovido: { titulo: "CFDI recuperado desde FacturAPI", tono: "success" },
  liberado: { titulo: "Reserva liberada, ya puedes reintentar el timbrado", tono: "success" },
  sin_cambios: { titulo: "Sin cambios", tono: "info" },
  too_early: { titulo: "Aún es pronto para recuperar", tono: "info" },
  no_pending: { titulo: "La factura ya no tiene reserva pendiente", tono: "info" },
  claim_perdido: { titulo: "La reserva cambió durante la recuperación", tono: "error" },
};

export function ClaimPendingBanner({ facturaId, facturapiId, facturapiClaimAt, notaCreditoId, soloLectura = false }: Props) {
  const [loading, setLoading] = useState(false);
  const qc = useQueryClient();

  const pending = facturapiId?.startsWith("PENDING:");
  const [, actualizar] = useState(0);
  const disponible = facturapiClaimAt ? Date.parse(facturapiClaimAt) + 180_000 : 0;
  useEffect(() => {
    const demora = disponible - Date.now();
    if (!pending || !(demora > 0)) return;
    const timer = setTimeout(() => actualizar(n => n + 1), demora);
    return () => clearTimeout(timer);
  }, [pending, disponible]);
  if (!pending) return null;

  const esNc = !!notaCreditoId;
  const puedeIntentar = !(disponible > Date.now());

  const onRecuperar = async () => {
    if (soloLectura) return;
    setLoading(true);
    try {
      const data = esNc
        ? await recuperarClaimNotaCredito(notaCreditoId!)
        : await recuperarClaimFactura(facturaId);
      const outcome = data?.outcome ?? "sin_cambios";
      const info = MENSAJES[outcome] ?? MENSAJES.sin_cambios;
      const description = data?.message;
      if (info.tono === "success") notifySuccess(undefined, { title: info.titulo, description });
      else if (info.tono === "error") {
        notifyError(undefined, {
          title: info.titulo,
          description,
          method: "ClaimPendingBanner.onRecuperar",
        });
      } else notifyInfo(undefined, { title: info.titulo, description });
      if (outcome === "promovido") await invalidarTrasTimbrado(qc, facturaId);
      else await qc.invalidateQueries({ queryKey: facturasKeys.detail(facturaId) });
      if (esNc) {
        await qc.invalidateQueries({ queryKey: facturasKeys.notasCredito(facturaId) });
      }
    } catch (err) {
      notifyError(undefined, {
        title: "No se pudo recuperar el timbrado",
        error: err,
        method: "ClaimPendingBanner.onRecuperar",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Alert variant="warning">
      <AlertTriangle className="size-4" />
      <AlertTitle>Timbrado en proceso interrumpido</AlertTitle>
      <AlertDescription className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <span>
          {esNc ? "Esta nota de crédito" : "Esta factura"} tiene un timbrado por confirmar. No vuelvas a timbrar.
          {" "}{puedeIntentar ? "Verifica si el CFDI se emitió." : "Podrás verificarlo tres minutos después del intento."}
        </span>
        {!soloLectura && <Hint label={!puedeIntentar ? "Espera al menos 3 minutos desde el intento de timbrado." : undefined}>
          <span className="inline-flex" tabIndex={loading || !puedeIntentar ? 0 : undefined}>
            <Button loading={loading}
              size="sm"
              variant="outline"
              onClick={onRecuperar}
              disabled={loading || !puedeIntentar}
            >
              <RefreshCw className="size-4 mr-1" />
              Verificar y recuperar
            </Button>
          </span>
        </Hint>}
      </AlertDescription>
    </Alert>
  );
}
