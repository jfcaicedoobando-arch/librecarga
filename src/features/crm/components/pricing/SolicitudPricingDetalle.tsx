/**
 * Detalle de una solicitud: datos del solicitante, reloj, respuesta y acciones.
 * La respuesta son tarifas del catálogo ligadas a la solicitud; las opciones
 * capturadas con el formulario anterior se muestran sólo para consulta.
 */
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AjustePlazoPricing } from "./AjustePlazoPricing";
import { esGerenteOps } from "@/features/crm/services/pricing/plazoPricing";
import { Link } from "react-router";
import { useAuth } from "@/lib/contexts/AuthContext";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { useOpcionesPricing } from "@/features/crm/hooks/usePricingCrm";
import { useTarifasRespuestaPricing } from "@/features/crm/hooks/useTarifasRespuestaPricing";
import { esRolPricing, esAutorSolicitud, puedeAgregarTarifaRespuesta, puedeEditarSolicitud, solicitudAbierta } from "@/features/crm/services/pricing/permisosPricing";
import type { SolicitudPricingRow } from "@/features/crm/services/pricing/tiposPricing";
import { AVISO_OPORTUNIDAD_PRICING, oportunidadCotizable } from "@/features/crm/services/pricing/oportunidadCotizable";
import { enTrabajo } from "@/features/crm/services/pricing/estadosPricing";
import { AccionesSolicitudPricing } from "./AccionesSolicitudPricing";
import { AdjuntosSolicitudPricing } from "./AdjuntosSolicitudPricing";
import { OpcionPricingEditor } from "./OpcionPricingEditor";
import { EnviarSolicitudFinal } from "./EnviarSolicitudFinal";
import { ResumenSolicitudPricing } from "./ResumenSolicitudPricing";
import { RespuestaSolicitudPricing } from "./RespuestaSolicitudPricing";
import { SolicitudPricingDialog } from "./SolicitudPricingDialog";
import { RecotizarPricing } from "./fase6/RecotizarPricing";
import { puedeRecotizar } from "@/features/crm/services/pricing/versionesPricing";
import { VersionesPricing } from "./fase6/VersionesPricing";
import { CostoVsRealPricing } from "./fase6/CostoVsRealPricing";
import { PerdidaPricing } from "./fase6/PerdidaPricing";

interface Props { solicitud: SolicitudPricingRow }

function puedeUsarRespuesta(s: SolicitudPricingRow, userId: string | undefined, esPricing: boolean) {
  return esPricing || esAutorSolicitud(s, userId);
}

function puedeCotizarSolicitud(estado: string, puedeElegir: boolean, puedeEscribir: boolean) {
  return puedeElegir && puedeEscribir && !["cotizada", "cancelada", "sin_opcion"].includes(estado);
}

function CotizacionFinalizada({ solicitud: s }: Props) {
  const { effectiveRole } = useAuth();
  const cotizacion = s.cotizacion_finalizada;
  const recotizable = puedeRecotizar(s, esRolPricing(effectiveRole));
  if (s.estado !== "cotizada" && !recotizable && s.version <= 1) return null;
  return <div className="flex flex-wrap items-center gap-2">
    {s.version > 1 && <Badge variant="outline">Versión {s.version}</Badge>}
    {s.estado === "cotizada" && <Badge variant="success">Finalizada</Badge>}
    {s.estado === "cotizada" && cotizacion && (
      <Button asChild variant="link">
        <Link to={`/cotizaciones/${cotizacion.id}`} className="font-mono">{cotizacion.folio}</Link>
      </Button>
    )}
    {recotizable && <RecotizarPricing solicitud={s} />}
  </div>;
}

function estadoConsultaRespuesta(
  opciones: ReturnType<typeof useOpcionesPricing>,
  tarifas: ReturnType<typeof useTarifasRespuestaPricing>,
) {
  return {
    enCurso: opciones.isFetching || opciones.isPending || tarifas.isFetching || tarifas.isPending,
    error: opciones.isError || tarifas.isError,
    reintentar: () => { void opciones.refetch(); void tarifas.refetch(); },
  };
}

export function SolicitudPricingDetalle({ solicitud: s }: Props) {
  const { effectiveRole, user } = useAuth();
  const { canWriteCotizaciones } = usePermissions();
  const userId = user?.id;
  const [editando, setEditando] = useState(false);
  const esPricing = esRolPricing(effectiveRole);
  const opcionesRespuesta = useOpcionesPricing(s.id);
  const opciones = opcionesRespuesta.data ?? [];
  const tarifasRespuesta = useTarifasRespuestaPricing(s.id, enTrabajo(s.estado));
  const editable = esPricing && enTrabajo(s.estado);
  const puedeCancelar = solicitudAbierta(s) && (esPricing || s.created_by === userId);
  const puedeEditar = puedeEditarSolicitud(s, userId, esPricing);
  const puedeElegir = puedeUsarRespuesta(s, userId, esPricing);
  const permiteCotizar = puedeCotizarSolicitud(s.estado, puedeElegir, canWriteCotizaciones);
  const puedeCotizar = permiteCotizar && oportunidadCotizable(s);
  const tarifas = tarifasRespuesta.data ?? [];
  const tarifasRespondidas = s.estado === "respondida"
    ? new Set(tarifas.map((tarifa) => tarifa.id))
    : undefined;

  return (
    <div className="space-y-4">
      <AccionesSolicitudPricing solicitud={s} puedeCancelar={puedeCancelar} puedeResponder={editable}
        puedeEditar={puedeEditar} puedeCopiar={puedeElegir} onEditar={() => setEditando(true)}
        numOpciones={opciones.length + tarifas.length}
        consultaRespuesta={estadoConsultaRespuesta(opcionesRespuesta, tarifasRespuesta)} />
      <SolicitudPricingDialog open={editando} onOpenChange={setEditando}
        oportunidadId={s.oportunidad_id ?? ""} solicitud={s} />
      <ResumenSolicitudPricing solicitud={s} />
      <CotizacionFinalizada solicitud={s} />
      <PerdidaPricing solicitud={s} esPricing={esPricing} />
      <CostoVsRealPricing solicitudId={s.id} />
      {esGerenteOps(effectiveRole) && <AjustePlazoPricing solicitud={s} />}
      <AdjuntosSolicitudPricing organizationId={s.organization_id} solicitudId={s.id}
        puedeAdjuntar={s.estado !== "cancelada"} peligrosa={s.imo === true} />
      <EnviarSolicitudFinal solicitud={s} puede={puedeElegir} />
      {permiteCotizar && !puedeCotizar && (
        <p role="status" className="text-body-sm text-muted-foreground">{AVISO_OPORTUNIDAD_PRICING}</p>
      )}
      {opciones.map((o) => (
        <OpcionPricingEditor key={o.id} solicitudId={s.id} organizationId={s.organization_id}
          orden={o.orden} opcion={o} editable={false} />
      ))}
      <RespuestaSolicitudPricing solicitud={s} opciones={opciones} tarifasRespuesta={tarifasRespuesta}
        puedeElegir={puedeElegir} puedeCotizar={puedeCotizar} tarifasRespondidas={tarifasRespondidas}
        editable={(enTrabajo(s.estado) || s.estado === "respondida") && puedeAgregarTarifaRespuesta(effectiveRole)}
        onSaved={() => { void tarifasRespuesta.refetch(); }} />
      <VersionesPricing solicitudId={s.id} version={s.version} />
    </div>
  );
}
