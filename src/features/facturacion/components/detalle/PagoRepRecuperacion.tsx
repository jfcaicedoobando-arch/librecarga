import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { CfdiEstadoBadge } from "@/features/facturacion/components/CfdiEstadoBadge";
import { invalidarTrasRep } from "@/features/facturacion/hooks/invalidarRep";
import { recuperarClaimRep, type RecuperarClaimRepResponse } from "@/features/facturacion/services/claimPending";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { notifyError, notifyInfo, notifySuccess } from "@/lib/ui/appFeedback";

const ESPERA_VERIFICACION_MS = 3 * 60_000;

const MENSAJES: Record<RecuperarClaimRepResponse["outcome"], string> = {
  promovido: "REP recuperado de Facturapi",
  liberado: "Verificación completa. Ya puedes timbrar este REP",
  too_early: "Podrás verificar el REP tres minutos después del intento",
  timbrado_pendiente: "Facturapi aún está procesando el REP. Vuelve a verificar su estado más tarde",
  sin_cambios: "El REP sigue por verificar. Revisa el estado del cobro antes de continuar",
  no_pending: "La reserva del REP ya no está pendiente. Revisa el historial actualizado",
  claim_perdido: "La reserva cambió. Revisa el historial actualizado antes de continuar",
};

interface Props {
  pagoId: string;
  facturaId?: string;
  claimAt?: string | null;
  editable: boolean;
  onLiberado: () => void;
}

export function PagoRepRecuperacion({ editable, ...props }: Props) {
  const objetivo = useRef<HTMLDivElement>(null);
  const id = "rep-" + props.pagoId;
  useEffect(() => {
    const enfocar = () => {
      if (window.location.hash !== "#" + id) return;
      objetivo.current?.scrollIntoView?.({ block: "center" });
      objetivo.current?.focus({ preventScroll: true });
    };
    enfocar();
    window.addEventListener("hashchange", enfocar);
    return () => window.removeEventListener("hashchange", enfocar);
  }, [id]);

  return (
    <div id={id} ref={objetivo} tabIndex={-1}
      className="flex flex-wrap items-center gap-1.5 rounded-md target:bg-accent target:ring-2 target:ring-ring">
      <CfdiEstadoBadge tono="borrador" className="whitespace-normal">REP por verificar</CfdiEstadoBadge>
      {editable && <BotonRecuperarRep {...props} />}
    </div>
  );
}

function BotonRecuperarRep({ pagoId, facturaId, claimAt, onLiberado }: Omit<Props, "editable">) {
  const { canEmitirFactura, role } = usePermissions();
  const autorizado = canEmitirFactura || role === "ejecutivo_cobranza";
  const qc = useQueryClient();
  const enCurso = useRef(false);
  const [loading, setLoading] = useState(false);
  const [ahora, setAhora] = useState(Date.now);
  const [esperaServidorHasta, setEsperaServidorHasta] = useState(0);
  const inicio = claimAt ? Date.parse(claimAt) : NaN;
  const disponible = Math.max(Number.isFinite(inicio) ? inicio + ESPERA_VERIFICACION_MS : 0, esperaServidorHasta);
  const esperar = disponible > ahora;
  useEffect(() => {
    if (!autorizado || !esperar) return;
    const timer = setTimeout(() => setAhora(Date.now()), Math.max(0, disponible - Date.now()));
    return () => clearTimeout(timer);
  }, [autorizado, disponible, esperar]);

  if (!autorizado) return null;

  const verificar = async (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (disponible > Date.now() || enCurso.current) return;
    enCurso.current = true;
    setLoading(true);
    try {
      const resultado = await recuperarClaimRep(pagoId);
      const { outcome, edad_minutos } = resultado;
      const title = MENSAJES[outcome];
      if (outcome === "promovido" || outcome === "liberado") {
        notifySuccess(undefined, { title });
        if (outcome === "liberado") onLiberado();
      } else {
        if (outcome === "too_early" && edad_minutos !== undefined) {
          const momento = Date.now();
          setAhora(momento);
          setEsperaServidorHasta(momento + Math.max(1_000, ESPERA_VERIFICACION_MS - edad_minutos * 60_000));
        }
        notifyInfo(undefined, { title });
      }
    } catch (error) {
      notifyError(undefined, {
        title: "No se pudo verificar el REP",
        description: "Vuelve a verificar el estado del REP más tarde.",
        method: "REP_VERIFICAR_RECUPERAR",
        error,
      });
    } finally {
      invalidarTrasRep(qc, facturaId);
      setLoading(false);
      enCurso.current = false;
    }
  };

  return (
    <>
      <Button type="button" size="sm" variant="outline" className="min-h-11 md:min-h-9"
        loading={loading} disabled={loading || esperar} onClick={verificar}>
        Verificar y recuperar
      </Button>
      {esperar && <span className="text-label text-muted-foreground">Disponible tres minutos después del intento</span>}
    </>
  );
}
