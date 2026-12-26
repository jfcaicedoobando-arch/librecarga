import { newRequestId } from "@/lib/idempotency";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { Calculator } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { useAuth } from "@/lib/contexts/AuthContext";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { usePuertos } from "@/features/catalogos/hooks";
import { hoyMx } from "@/lib/date/mx";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { getSessionCacheGeneration, subscribeSessionCacheGeneration } from "@/lib/auth/sessionCacheRegistry";
import { ErrorEnvioSolicitudPricing, useGuardarSolicitud } from "@/features/crm/hooks/usePricingCrm";
import { prefillRutaDesdeOportunidad, type OportunidadPricingPrefill } from "@/features/crm/services/pricing/puertosPorPais";
import { camposFaltantesSolicitud, type SolicitudPricingRow } from "@/features/crm/services/pricing/tiposPricing";
import { subirAdjunto } from "@/features/crm/services/pricing/adjuntosPricing";
import { notifyError } from "@/lib/ui/appFeedback";
import { SolicitudPricingCampos, type DatosSolicitud } from "./SolicitudPricingCampos";
import { AdjuntosSolicitudPricing } from "./AdjuntosSolicitudPricing";
import { AdjuntosPendientes } from "./AdjuntosPendientes";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  oportunidadId: string;
  clienteNombre?: string | null;
  oportunidadPrefill?: OportunidadPricingPrefill | null;
  solicitud?: SolicitudPricingRow | null;
  onRevisarTarifario?: (solicitudId: string) => void;
}

const FORM_ID = "solicitud-pricing";

function inicial(
  userId: string,
  cliente: string | null | undefined,
  s: SolicitudPricingRow | null | undefined,
  rutaInicial: ReturnType<typeof prefillRutaDesdeOportunidad>,
): DatosSolicitud {
  if (s) {
    const { folio: _f, organization_id: _o, oportunidad_id: _p, oportunidad: _op, ...resto } = s;
    return resto;
  }
  return {
    solicitante_id: userId, fecha: hoyMx(), cliente: cliente ?? null, complejidad: "media",
    ...(rutaInicial.servicio ? { servicio: rutaInicial.servicio } : {}),
    ...(rutaInicial.origen ? { origen: rutaInicial.origen } : {}),
    ...(rutaInicial.pol ? { pol: rutaInicial.pol } : {}),
    ...(rutaInicial.destino ? { destino: rutaInicial.destino } : {}),
    ...(rutaInicial.pod ? { pod: rutaInicial.pod } : {}),
  };
}

export function SolicitudPricingDialog(props: Props) {
  const { user } = useAuth();
  const { organizationId } = useOrgActiva();
  const authGeneration = useSyncExternalStore(subscribeSessionCacheGeneration, getSessionCacheGeneration, getSessionCacheGeneration);
  const solicitud = props.solicitud?.oportunidad_id === props.oportunidadId
    && props.solicitud.organization_id === organizationId ? props.solicitud : null;
  const identidad = JSON.stringify([props.solicitud?.id, props.oportunidadId, organizationId, user?.id, authGeneration]);
  // Cambiar identidad o cerrar desmonta la captura y revoca sus continuaciones.
  return props.open ? <SesionSolicitudPricing key={identidad} {...props} solicitud={solicitud}
    organizationId={organizationId} userId={user?.id} /> : null;
}

function SesionSolicitudPricing({ open, onOpenChange, oportunidadId, clienteNombre, oportunidadPrefill, solicitud, organizationId, userId, onRevisarTarifario }:
  Props & { organizationId?: string | null; userId?: string }) {
  const guardar = useGuardarSolicitud();
  const { data: catalogo = [] } = usePuertos();
  const puertos = catalogo;
  const [datos, setDatos] = useState<DatosSolicitud>(() => inicial(userId ?? "", clienteNombre, solicitud, prefillRutaDesdeOportunidad(puertos, oportunidadPrefill)));
  const [sucio, setSucio] = useState(false);
  const prefillPuertosAplicado = useRef(Boolean(solicitud) || puertos.length > 0);
  useEffect(() => {
    if (prefillPuertosAplicado.current || solicitud || !oportunidadPrefill || puertos.length === 0 || sucio) return;
    prefillPuertosAplicado.current = true;
    const r = prefillRutaDesdeOportunidad(puertos, oportunidadPrefill);
    setDatos((p) => ({ ...p, servicio: p.servicio ?? r.servicio ?? undefined, origen: p.origen ?? r.origen, pol: p.pol ?? r.pol, destino: p.destino ?? r.destino, pod: p.pod ?? r.pod }));
  }, [puertos, oportunidadPrefill, solicitud, sucio]);
  const [pendientes, setPendientes] = useState<File[]>([]);
  const idGuardado = useRef(solicitud?.id);
  const [idCreacion] = useState(newRequestId);
  const generacion = useRef<object | null>(null);
  const enCurso = useRef(false);
  const [procesando, setProcesando] = useState(false);
  const [envioSinConfirmar, setEnvioSinConfirmar] = useState(false);
  const [fechasInv, setFechasInv] = useState<Record<string, boolean>>({});
  const fechaInvalida = Object.values(fechasInv).some(Boolean);
  const busy = procesando || guardar.isPending;

  useLayoutEffect(() => {
    const token = {};
    generacion.current = token;
    return () => { if (generacion.current === token) generacion.current = null; };
  }, []);

  const set = <K extends keyof DatosSolicitud>(campo: K, valor: DatosSolicitud[K]) => {
    setDatos((p) => ({ ...p, [campo]: valor }));
    setSucio(true);
  };

  const ejecutar = async (enviar: boolean, revisar = false) => {
    const token = generacion.current;
    if (!organizationId || !token || enCurso.current || guardar.isPending) return;
    const scope = captureAuthOperationScope();
    const vigente = () => generacion.current === token && scope.isCurrent();
    enCurso.current = true;
    setProcesando(true);
    try {
      const id = await guardar.mutateAsync(
        { id: idGuardado.current, enviar, vigente, datos: { ...datos, ...(!idGuardado.current && { id: idCreacion }), organization_id: organizationId, oportunidad_id: oportunidadId, folio: "" } },
      );
      if (!vigente()) return;
      idGuardado.current = id;
      setEnvioSinConfirmar(false);
      if (!await subirPendientes(organizationId, id, vigente)) return;
      if (!vigente()) return;
      setSucio(false);
      if (revisar) onRevisarTarifario?.(id);
      onOpenChange(false);
    } catch (error) {
      if (!vigente()) return;
      if (error instanceof ErrorEnvioSolicitudPricing) {
        idGuardado.current = error.solicitudId;
        setEnvioSinConfirmar(true);
        // Los datos ya se guardaron; los archivos aún no se han subido.
        setSucio(pendientes.length > 0);
      }
      // El hook muestra el error de guardado o de envío.
    } finally {
      if (vigente()) {
        enCurso.current = false;
        setProcesando(false);
      }
    }
  };
  const subirPendientes = async (orgId: string, id: string, vigente: () => boolean) => {
    for (let i = 0; i < pendientes.length; i++) {
      if (!vigente()) return false;
      try {
        await subirAdjunto(orgId, id, pendientes[i]);
      } catch (error) {
        if (vigente()) {
          setPendientes(pendientes.slice(i));
          setSucio(true);
          notifyError(undefined, { title: "La solicitud se guardó con archivos pendientes",
            description: "Vuelve a guardar para subir los archivos que quedan.", error, method: "CRM_PRICING_ADJUNTO" });
        }
        return false;
      }
    }
    return true;
  };
  // El envío final se hace desde el detalle, tras revisar el tarifario.
  const faltantes = camposFaltantesSolicitud(datos);
  const setFechaInvalida = (campo: string, inv: boolean) =>
    setFechasInv((p) => (p[campo] === inv ? p : { ...p, [campo]: inv }));
  const completa = faltantes.length === 0 && !fechaInvalida;
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (completa) void ejecutar(false, true);
  };

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      icon={Calculator}
      title={solicitud ? `Solicitud ${solicitud.folio}` : "Nueva solicitud a Pricing"}
      description="El folio se asigna solo al guardar."
      size="lg"
      formId={FORM_ID}
      onSubmit={onSubmit}
      isDirty={sucio && !busy}
      busy={busy}
      stickyTop={envioSinConfirmar && <p role="status" className="text-body-sm">
        La solicitud se guardó, pero no se confirmó el envío a Pricing. Puedes reintentar Enviar o guardar el borrador; se reutilizará la misma solicitud.
      </p>}
      footer={
        <>
          <Button type="button" variant="outline" disabled={busy} onClick={() => { void ejecutar(false); }}>
            Guardar borrador
          </Button>
          <Button type="submit" form={FORM_ID} disabled={!completa || busy}
            aria-describedby={completa ? undefined : "pr-faltantes"}>
            {busy ? "Guardando…" : "Revisar tarifario"}
          </Button>
        </>
      }
    >
      {!completa && <p id="pr-faltantes" role="status" className="text-body-sm text-muted-foreground">
        Completa estos datos para revisar el tarifario: {faltantes.join(", ")}.
      </p>}
      <SolicitudPricingCampos datos={datos} set={set} disabled={busy} onFechaInvalidaChange={setFechaInvalida} />
      {solicitud && organizationId
        ? <AdjuntosSolicitudPricing organizationId={organizationId} solicitudId={solicitud.id} puedeAdjuntar peligrosa={datos.imo === true} />
        : <AdjuntosPendientes archivos={pendientes} onChange={(f) => { setPendientes(f); setSucio(true); }} disabled={busy} peligrosa={datos.imo === true} />}
    </FormDialogShell>
  );
}
