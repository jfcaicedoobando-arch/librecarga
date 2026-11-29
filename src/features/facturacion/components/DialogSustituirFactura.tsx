/**
 * DialogSustituirFactura — Wizard de sustitución (motivo SAT 01).
 *
 * Flujo single-tab (v13.301.0+):
 *   1) Confirmar intención → duplicar factura como borrador (RPC).
 *   2) Navegar en la misma pestaña al detalle del borrador (persistencia en
 *      sessionStorage por `facturaId`).
 *   3) Regresar y confirmar cancelación motivo 01 con la sustituta timbrada.
 */
import { useState } from "react";
import { useFacturaAsyncScope } from "../hooks/useFacturaAsyncScope";
import { useNavigate } from "react-router";
import { Replace, ArrowRight, Ban, RotateCw } from "lucide-react";
import { notifyInfo, notifySuccess } from "@/lib/ui/appFeedback";
import { Button } from "@/components/ui/button";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { duplicarFacturaParaSustitucion } from "@/features/facturacion/services/facturapi";
import { listarSustitutas } from "@/features/facturacion/services/sustitutasDeFactura";
import { Hint } from "@/components/shared/Hint";
import { useCancelarFactura } from "@/features/facturacion/hooks/useTimbrarFactura";
import { notifyError } from "@/lib/ui/appFeedback";
import { reportCaughtError } from "@/lib/observability/reportCaughtError";
import { clearPersisted, writePersisted } from "@/features/facturacion/services/sustitucionPersistence";
import { useSustitucionState } from "@/features/facturacion/hooks/useSustitucionState";
import { ConfirmarBody, IntroBody } from "./sustitucion/SustitucionBodies";

interface Props {
  facturaId: string | null;
  numero?: string;
  uuidOriginal?: string | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}




export function DialogSustituirFactura({ facturaId, numero, uuidOriginal, open, onOpenChange }: Props) {
  const { scope, capturar } = useFacturaAsyncScope(facturaId ?? undefined, open);
  const [duplicandoEn, setDuplicandoEn] = useState<typeof scope | null>(null);
  const duplicando = duplicandoEn === scope;
  const navigate = useNavigate();
  const cancelar = useCancelarFactura();
  const busy = duplicando || Boolean(cancelar.isPending);
  const s = useSustitucionState(facturaId, open);

  if (!facturaId) return null;

  const reset = () => { s.setStep("intro"); s.setNuevaId(null); };

  const handleYaSustituida = async (vigente: () => boolean) => {
    try {
      if (!vigente()) return true;
      const [existente] = await listarSustitutas(facturaId);
      if (!vigente()) return true;
      if (!existente) return false;
      writePersisted(facturaId, existente.id);
      notifyInfo(undefined, { title: "Esta factura ya tiene un borrador sustituto. Te llevamos a él." });
      onOpenChange(false);
      navigate(`/facturacion/${existente.id}?accion=timbrar`);
      return true;
    } catch (lookupErr) {
      reportCaughtError(lookupErr, { feature: "facturacion", op: "listar_sustitutas_fallback" }, { facturaId });
      return false;
    }
  };

  const handleDuplicar = async () => {
    const vigente = capturar();
    if (!vigente()) return;
    setDuplicandoEn(scope);
    try {
      const id = await duplicarFacturaParaSustitucion(facturaId);
      if (!vigente()) return;
      writePersisted(facturaId, id);
      notifySuccess(undefined, { title: "Borrador sustituto creado" });
      onOpenChange(false);
      navigate(`/facturacion/${id}?accion=timbrar`);
    } catch (err) {
      if (!vigente()) return;
      const msg = (err as Error)?.message ?? "";
      if (msg.includes("factura_ya_sustituida") && (await handleYaSustituida(vigente))) return;
      reportCaughtError(err, { feature: "facturacion", op: "duplicar_para_sustitucion" }, { facturaId });
      notifyError(undefined, { title: "No se pudo duplicar", error: err as Error, method: "FEATURES_FACTURACION_DIALOG_SUSTITUIR_1" });
    } finally {
      if (vigente()) setDuplicandoEn((actual) => actual === scope ? null : actual);
    }
  };

  const handleIrABorrador = () => {
    if (!s.nuevaId) return;
    onOpenChange(false);
    navigate(`/facturacion/${s.nuevaId}?accion=timbrar`);
  };

  const handleReiniciar = () => { clearPersisted(facturaId); reset(); };

  const handleCancelarOriginal = () => {
    const vigente = capturar();
    if (!vigente() || !s.nuevaId) return;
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
              <Button variant="outline" onClick={handleReiniciar} disabled={busy}>
                <RotateCw className="h-4 w-4 mr-1" /> Reiniciar
              </Button>
              <Button variant="secondary" onClick={handleIrABorrador} disabled={busy}>
                Volver al borrador
              </Button>
              <Hint label={!s.sustitutaTimbrada ? "La sustituta debe estar timbrada" : undefined}>
                <Button
                  variant="destructive"
                  onClick={handleCancelarOriginal}
                  disabled={cancelar.isPending || !s.sustitutaTimbrada}
                >
                  <Ban className="h-4 w-4 mr-1" />
                  {cancelar.isPending ? "Cancelando…" : "Cancelar original"}
                </Button>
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
