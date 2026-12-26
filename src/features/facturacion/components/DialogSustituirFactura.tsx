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
  const cancelarBloqueado = Boolean(cancelar.isPending) || !s.sustitutaTimbrada;
  const reset = () => { s.setStep("intro"); s.setNuevaId(null); };

  const handleIrABorrador = () => {
    if (!s.nuevaId) return;
    onOpenChange(false);
    navigate(`/facturacion/${s.nuevaId}${s.sustitutaTimbrada ? "" : "?accion=timbrar"}`);
  };

  const handleReiniciar = () => { if (facturaId) clearPersisted(facturaId); reset(); };

  const handleCancelarOriginal = () => {
    const vigente = capturar();
    if (!vigente() || !s.nuevaId || !s.sustitutaTimbrada) return;
    cancelar.mutate({ facturaId: facturaId!, motivo: "01", sustituidaPorFacturaId: s.nuevaId }, {
      onSuccess: () => { if (!vigente()) return; clearPersisted(facturaId!); onOpenChange(false); reset(); },
    });
  };
  if (!facturaId) return null;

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
        <SustitucionFooter
          step={s.step}
          busy={busy}
          duplicando={duplicando}
          uuidOriginal={uuidOriginal}
          vinculadaId={vinculadaId}
          sustitutaTimbrada={s.sustitutaTimbrada}
          cancelarPending={Boolean(cancelar.isPending)}
          cancelarBloqueado={cancelarBloqueado}
          onClose={() => onOpenChange(false)}
          onDuplicar={handleDuplicar}
          onReiniciar={handleReiniciar}
          onIrABorrador={handleIrABorrador}
          onCancelarOriginal={handleCancelarOriginal}
        />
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

interface FooterProps {
  step: "intro" | "confirmar";
  busy: boolean;
  duplicando: boolean;
  uuidOriginal?: string | null;
  vinculadaId?: string | null;
  sustitutaTimbrada: boolean;
  cancelarPending: boolean;
  cancelarBloqueado: boolean;
  onClose: () => void;
  onDuplicar: () => void;
  onReiniciar: () => void;
  onIrABorrador: () => void;
  onCancelarOriginal: () => void;
}

function SustitucionFooter(p: FooterProps) {
  return (
    <>
      <Button variant="outline" onClick={p.onClose} disabled={p.busy}>Cerrar</Button>
      {p.step === "intro" && (
        <Button onClick={p.onDuplicar} disabled={p.duplicando || !p.uuidOriginal}>
          {p.duplicando ? "Creando…" : (<>Crear borrador y continuar <ArrowRight className="h-4 w-4 ml-1" /></>)}
        </Button>
      )}
      {p.step === "confirmar" && (
        <>
          {!p.vinculadaId && (
            <Button variant="outline" onClick={p.onReiniciar} disabled={p.busy}>
              <RotateCw className="h-4 w-4 mr-1" /> Reiniciar
            </Button>
          )}
          <Button variant="secondary" onClick={p.onIrABorrador} disabled={p.busy}>
            {p.sustitutaTimbrada ? "Ver sustituta" : "Volver al borrador"}
          </Button>
          <Hint label={!p.sustitutaTimbrada ? "La sustituta debe estar timbrada" : undefined}>
            <span className="inline-flex" tabIndex={p.cancelarBloqueado ? 0 : undefined}>
              <Button variant="destructive" onClick={p.onCancelarOriginal} disabled={p.cancelarBloqueado}>
                <Ban className="size-4 mr-1" />
                {p.cancelarPending ? "Cancelando…" : "Cancelar original"}
              </Button>
            </span>
          </Hint>
        </>
      )}
    </>
  );
}
