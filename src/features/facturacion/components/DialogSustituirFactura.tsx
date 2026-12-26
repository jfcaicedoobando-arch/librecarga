/**
 * DialogSustituirFactura — Wizard de sustitución (motivo SAT 01).
 *
 * Flujo single-tab (v13.301.0+):
 *   1) Confirmar intención → duplicar factura como borrador (RPC).
 *   2) Navegar en la misma pestaña al detalle del borrador (persistencia en
 *      sessionStorage por `facturaId`).
 *   3) Regresar y confirmar cancelación motivo 01 con la sustituta timbrada.
 */
import { useFacturaAsyncScope } from "../hooks/useFacturaAsyncScope";
import { useNavigate } from "react-router";
import { Replace, ArrowRight, Ban, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { Hint } from "@/components/shared/Hint";
import { useCancelarFactura } from "@/features/facturacion/hooks/useTimbrarFactura";
import { useDuplicarParaSustitucion } from "@/features/facturacion/hooks/useDuplicarParaSustitucion";
import { clearPersisted } from "@/features/facturacion/services/sustitucionPersistence";
import { useSustitucionState } from "@/features/facturacion/hooks/useSustitucionState";
import { ConfirmarBody, IntroBody } from "./sustitucion/SustitucionBodies";

interface Props {
  facturaId: string | null;
  numero?: string;
  vinculadaId?: string | null;
  uuidOriginal?: string | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}




export function DialogSustituirFactura({ facturaId, numero, uuidOriginal, vinculadaId, open, onOpenChange }: Props) {
  const { scope, capturar } = useFacturaAsyncScope(facturaId ?? undefined, open);
  const navigate = useNavigate();
  const cancelar = useCancelarFactura();
  const s = useSustitucionState(facturaId, open, vinculadaId);
  const { duplicar: handleDuplicar, duplicando } = useDuplicarParaSustitucion({
    facturaId,
    scope,
    capturar,
    onDuplicada: (id) => {
      onOpenChange(false);
      navigate(`/facturacion/${id}?accion=timbrar`);
    },
  });
  const busy = duplicando || Boolean(cancelar.isPending);

  if (!facturaId) return null;

  const reset = () => { s.setStep("intro"); s.setNuevaId(null); };

  const handleIrABorrador = () => {
    if (!s.nuevaId) return;
    onOpenChange(false);
    navigate(`/facturacion/${s.nuevaId}${s.sustitutaTimbrada ? "" : "?accion=timbrar"}`);
  };

  const handleReiniciar = () => { clearPersisted(facturaId); reset(); };

  const handleCancelarOriginal = () => {
    const vigente = capturar();
    if (!vigente() || !s.nuevaId || !s.sustitutaTimbrada) return;
    cancelar.mutate({ facturaId, motivo: "01", sustituidaPorFacturaId: s.nuevaId }, {
      onSuccess: () => { if (!vigente()) return; clearPersisted(facturaId); onOpenChange(false); reset(); },
    });
  };

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      busy={busy}
      icon={Replace}
      title={`Sustituir CFDI ${numero ?? ""}`}
      description="Sustitución SAT motivo 01. Se crea una nueva factura, la editas/timbras y al confirmar se cancela la original enlazándolas."
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cerrar</Button>

          {s.step === "intro" && (
            <Button onClick={handleDuplicar} disabled={duplicando || !uuidOriginal}>
              {duplicando ? "Creando…" : (<>Crear borrador y continuar <ArrowRight className="h-4 w-4 ml-1" /></>)}
            </Button>
          )}

          {s.step === "confirmar" && (
            <>
              {!vinculadaId && <Button variant="outline" onClick={handleReiniciar} disabled={busy}>
                <RotateCw className="h-4 w-4 mr-1" /> Reiniciar
              </Button>}
              <Button variant="secondary" onClick={handleIrABorrador} disabled={busy}>
                {s.sustitutaTimbrada ? "Ver sustituta" : "Volver al borrador"}
              </Button>
              <Hint label={!s.sustitutaTimbrada ? "La sustituta debe estar timbrada" : undefined}>
                <span className="inline-flex">
                  <Button
                    variant="destructive"
                    onClick={handleCancelarOriginal}
                    disabled={cancelar.isPending || !s.sustitutaTimbrada}
                  >
                    <Ban className="size-4 mr-1" />
                    {cancelar.isPending ? "Cancelando…" : "Cancelar original"}
                  </Button>
                </span>
              </Hint>
            </>
          )}
        </>
      }
    >
      {s.step === "intro" && <IntroBody numero={numero} uuidOriginal={uuidOriginal} />}

      {s.step === "confirmar" && (
        <ConfirmarBody
          numero={numero}
          isLoading={s.sustitutaQuery.isLoading}
          timbrada={s.sustitutaTimbrada}
          estadoLabel={s.sustitutaEstadoLabel}
        />
      )}
    </FormDialogShell>
  );
}
