import { EnviarCotizacionDialog } from "@/features/cotizacion/components/detalle/EnviarCotizacionDialog";
import { HistorialEnviosCard } from "@/features/cotizacion/components/detalle/HistorialEnviosCard";
import SeccionCostosInternosPLUnificado from "@/features/cotizacion/components/SeccionCostosInternosPLUnificado";
import DialogConvertirProspecto from "@/features/cotizacion/components/DialogConvertirProspecto";
import SeccionMercanciaCotizacionDetalle from "@/features/cotizacion/components/SeccionMercanciaCotizacionDetalle";
import { CotizacionDetalleEmbarques, CotizacionDetalleAcciones } from "@/features/cotizacion/components/CotizacionDetalleSecciones";
import { CotizacionDatosGeneralesCard } from "@/features/cotizacion/components/detalle/CotizacionDatosGeneralesCard";
import { VersionesCotizacionCard } from "@/features/cotizacion/components/detalle/VersionesCotizacionCard";
import { CotizacionInactivaBanner } from "@/features/cotizacion/components/detalle/CotizacionInactivaBanner";
import { DialogAceptarCotizacion } from "@/features/cotizacion/components/detalle/DialogAceptarCotizacion";
import { CotizacionSinOportunidadBanner } from "@/features/cotizacion/components/detalle/CotizacionSinOportunidadBanner";
import { ProspectoBanner, ComentarioClienteCard, NotasCard } from "@/features/cotizacion/routes/detalle/CotizacionDetalleCards";
import { ReaprobacionTarifaBanner } from "@/features/cotizacion/components/revalidacion/ReaprobacionTarifaBanner";
import { SinDesgloseBanner } from "@/features/cotizacion/components/SinDesgloseBanner";
import { AvisoConceptosDescartados } from "@/features/cotizacion/components/AvisoConceptosDescartados";
import { useAuth } from "@/lib/contexts/AuthContext";
import { useClienteAutorizacion } from "@/features/cliente/hooks/useClienteAutorizacion";
import { usePermissions } from "@/hooks/shared";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import { CotizacionHandover } from "./CotizacionHandover";
import { useEstadoProgramacion } from "../../hooks/useHandoverProgramado";
import { HandoverProgramadoCard } from "./HandoverProgramadoCard";
import { CotizacionDetalleResumen } from "./CotizacionDetalleResumen";
import { fiscalDetalleCotizacion } from "../../domain/fiscalDetalleCotizacion";
import { faltaTarifaMaritimaFcl, type CotizacionDetalleContenidoProps as Props } from "./cotizacionDetalleContenido.types";

function datosAutorizacion(cotizacion: Props["cotizacion"], clienteEspecial: boolean) {
  return {
    version: cotizacion.version ?? 1,
    creadaPor: cotizacion.created_by ?? null,
    autorizacionInterna: {
      autorizadaAt: cotizacion.autorizada_at ?? null,
      autorizacionSolicitadaAt: cotizacion.autorizacion_solicitada_at ?? null,
      margenAutorizado: cotizacion.margen_autorizado_pct ?? null,
      clienteEspecial,
    },
  };
}

/** Renderiza el cuerpo de la vista de detalle (todo lo que va bajo el header). */
export function CotizacionDetalleContenido({
  cotizacion, id, effectiveRole, embarquesVinculados, historialEnvios,
  totales, dialogos, acciones,
}: Props) {
  const {
    tasaIva, conceptosVentaUSD, conceptosVentaMXN,
    totalUSD, totalMXN, conceptosDescartados,
  } = totales;
  const { showConvertir, setShowConvertir, enviarOpen, setEnviarOpen } = dialogos;
  const {
    clienteForm, setClienteForm, handleCambiarEstado,
    abrirDialogConvertir, handleConvertir, convertirProspecto, navigate, aceptar,
  } = acciones;
  const { user } = useAuth();
  const { pendiente } = useEstadoProgramacion(cotizacion);
  const {
    canAltaCliente, canCrearEmbarqueDesdeCotizacion, canWriteCotizaciones, canViewCostsOfCotizacion,
  } = usePermissions();
  const { autorizacion } = useClienteAutorizacion(
    (cotizacion as { cliente_id?: string | null }).cliente_id ?? null,
  );
  const { fiscal, fiscalPendiente, permiteRevision } =
    fiscalDetalleCotizacion(cotizacion, effectiveRole, canWriteCotizaciones, embarquesVinculados.length > 0);
  return (
    <>
      <CotizacionInactivaBanner
        cotizacionId={cotizacion.id}
        estado={cotizacion.estado}
        updatedAt={cotizacion.updated_at}
        canEdit={canWriteCotizaciones}
      />

      <ReaprobacionTarifaBanner
        cotizacionId={cotizacion.id}
        estado={(cotizacion as { estado_revalidacion?: string }).estado_revalidacion}
        estadoCotizacion={cotizacion.estado}
        deltaJsonb={(cotizacion as { revalidacion_delta_jsonb?: unknown }).revalidacion_delta_jsonb}
      />

      {cotizacion.sin_desglose_costos && (
        <SinDesgloseBanner onCargarCostos={() => navigate(`/cotizaciones/${cotizacion.id}/editar`)} />
      )}

      {/* v13.823.355 (YAGNI r2 · P1): las acciones de captura (incluido "Editar")
          son de ventas/operación. Con `canEdit` (que incluye finanzas)
          contador/tesorero veían "Editar" y el guardado fallaba con 42501. */}
      {canWriteCotizaciones && (
        <CotizacionDetalleAcciones
          tarifaOriginalId={cotizacion.tarifa_id}
          estado={cotizacion.estado}
          esProspecto={cotizacion.es_prospecto}
          numContenedores={cotizacion.num_contenedores}
          cotizacionId={id}
          {...datosAutorizacion(cotizacion, autorizacion.esEspecial)}
          operacion={{
            tieneEmbarquesVinculados: embarquesVinculados.length > 0 || !!cotizacion.embarque_id,
            handoverPendiente: pendiente,
          }}
          onCambiarEstado={handleCambiarEstado}
          onAbrirConvertir={abrirDialogConvertir}
          total={Math.max(totalUSD, totalMXN)}
          fiscalPendiente={fiscalPendiente}
          faltaTarifaMaritima={faltaTarifaMaritimaFcl(cotizacion)}
          rol={effectiveRole}
          usuarioActual={user?.id ?? null}
          requiereAutorizacionCliente={autorizacion.requiereAutorizacionCotizacion}
          puedeAltaCliente={canAltaCliente}
          tieneOportunidad={!!cotizacion.oportunidad_id}
        />
      )}

      {cotizacion.es_prospecto && !cotizacion.oportunidad_id && (
        <CotizacionSinOportunidadBanner
          cotizacionId={cotizacion.id}
          canWriteCotizaciones={canWriteCotizaciones}
          estadoCotizacion={cotizacion.estado}
        />
      )}

      {cotizacion.es_prospecto && (
        <ProspectoBanner
          empresa={cotizacion.prospecto_empresa}
          contacto={cotizacion.prospecto_contacto}
          email={cotizacion.prospecto_email}
          telefono={cotizacion.prospecto_telefono}
        />
      )}

      <CotizacionDatosGeneralesCard cotizacion={cotizacion} />
      <CotizacionHandover cotizacion={cotizacion} />
      <SeccionMercanciaCotizacionDetalle cotizacion={cotizacion} />

      <AvisoConceptosDescartados
        descartados={conceptosDescartados}
        conceptosValidos={conceptosVentaUSD.length + conceptosVentaMXN.length}
      />

      <CotizacionDetalleResumen totales={totales} fiscal={fiscal} cotizacion={cotizacion} permiteRevision={permiteRevision} />

      {canViewCostsOfCotizacion(cotizacion.created_by) && (
        <SeccionCostosInternosPLUnificado
          tipo="detalle"
          cotizacionId={cotizacion.id}
          conceptosUSD={conceptosVentaUSD}
          conceptosMXN={conceptosVentaMXN}
          conceptosDescartados={conceptosDescartados}
          cotizacionUpdatedAt={cotizacion.updated_at}
          estadoCotizacion={cotizacion.estado}
        />
      )}

      {cotizacion.comentario_cliente && <ComentarioClienteCard texto={cotizacion.comentario_cliente} />}
      {cotizacion.notas && <NotasCard texto={cotizacion.notas} />}

      <HandoverProgramadoCard cotizacion={cotizacion} puedeEditar={canWriteCotizaciones} />
      <CotizacionDetalleEmbarques
        embarques={embarquesVinculados}
        cotizacionEstado={cotizacion.estado}
        puedeCrearEmbarque={canCrearEmbarqueDesdeCotizacion && !pendiente}
        puedeVerEmbarque={hasRouteAccess(effectiveRole, "/embarques/:id")}
      />

      <HistorialEnviosCard {...historialEnvios} />
      <VersionesCotizacionCard cotizacionId={cotizacion.id} estadoActual={cotizacion.estado} />

      <DialogConvertirProspecto
        open={showConvertir}
        onOpenChange={setShowConvertir}
        clienteForm={clienteForm}
        setClienteForm={setClienteForm}
        onConvertir={handleConvertir}
        isPending={convertirProspecto.isPending}
      />

      <DialogAceptarCotizacion
        open={aceptar.open}
        onOpenChange={aceptar.setOpen}
        onConfirmar={() => void aceptar.confirmar()}
        enviando={aceptar.enviando}
        cargandoMoneda={aceptar.cargandoMoneda}
        monedaNoVerificada={aceptar.monedaNoVerificada}
        onReintentarMoneda={aceptar.reintentarMoneda}
        tieneOportunidad={!!cotizacion.oportunidad_id}
        hayChoqueMoneda={aceptar.hayChoqueMoneda}
        monedaCotizacion={(cotizacion as { moneda?: string | null }).moneda ?? null}
        monedaOportunidad={aceptar.monedaOportunidad}
      />

      <EnviarCotizacionDialog
        open={enviarOpen}
        onOpenChange={setEnviarOpen}
        cotizacion={cotizacion}
        totalMxn={totalMXN}
        totalUsd={totalUSD}
        tasaIva={tasaIva}
        envioPrevio={historialEnvios.envios[0]}
      />
    </>
  );
}
