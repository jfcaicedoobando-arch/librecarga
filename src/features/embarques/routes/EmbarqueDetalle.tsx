import { useLocation, useParams, useSearchParams } from "react-router";
import { PageContainer } from "@/components/shared/PageContainer";
import { useCallback, useState } from "react";

import { usePermissions, useTabsParam, useDocumentTitle } from "@/hooks/shared";
import {
  calcularEstadoEmbarque,
  getSiguienteEstado,
  useEmbarqueDetalleTracking,
} from "@/features/embarques/hooks";
import { useEmbarqueResumen } from "@/features/embarques/hooks/useEmbarqueQueries";


import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertTriangle } from "lucide-react";
import { CargaGuard } from "@/components/shared/states/CargaGuard";
import DialogEliminarEmbarque from "@/features/embarques/components/DialogEliminarEmbarque";
import DialogDuplicarEmbarque from "@/features/embarques/components/DialogDuplicarEmbarque";
import { EmbarqueDetalleHeader } from "@/features/embarques/components/EmbarqueDetalleHeader";
import { EmbarqueDetalleTabs } from "@/features/embarques/components/EmbarqueDetalleTabs";
import { EnlaceTrackingCopiadoDialog } from "@/features/embarques/components/tracking/EnlaceTrackingCopiadoDialog";
import { LoadingState, NotFoundState } from "./EmbarqueDetalleStates";
import { useRegisterBreadcrumbLabel } from "@/lib/contexts/BreadcrumbContext";
import { DemorasPorAutorizar } from '../components/demoras/DemorasPorAutorizar';
import { AprobacionMargenBorrador } from '../components/AprobacionMargenBorrador';
import { AvisoConsolidacion } from '../components/AvisoConsolidacion';
import { SeguimientoAuditoria } from '../components/SeguimientoAuditoria';
import { useConsolidacionEmbarque } from '../hooks/useConsolidacionEmbarque';
import { useEtiquetasMargen } from '../hooks/useEtiquetasMargen';
import { EtiquetaMargenBajo } from '../components/EtiquetaMargenBajo';
import { useBorradorNotaEmbarque } from '../hooks/useBorradorNotaEmbarque';

// v13.66.15: reordenadas por flujo (operación → finanzas → cierre → bitácora)
// y fusionadas (P&L+P&L Contenedor, Garantías+Demoras).
const TABS_VALIDOS = [
  "resumen", "tracking", "almacenaje", "documentos",
  "costos", "garantias", "seguros", "pnl", "facturacion", "conciliacion",
  "cierre", "notas",
] as const;

// Mapa de compatibilidad con deep-links antiguos (?tab=pnl-contenedor, ?tab=demoras).
// v13.347.0 — "facturas-entrantes" se fusionó dentro de la pestaña Costos.
const TABS_LEGACY: Record<string, (typeof TABS_VALIDOS)[number]> = {
  "pnl-contenedor": "pnl",
  "demoras": "garantias",
  "facturas-entrantes": "costos",
  "proforma": "facturacion",
};

function puedeAdministrarEmbarque(role: string | null) {
  return role === "admin" || role === "admin_org";
}

function useDetalleConsolidacion(embarque: { id: string; organization_id: string } | null | undefined, canEdit: boolean) {
  const consolidacion = useConsolidacionEmbarque(embarque?.organization_id ?? "", embarque?.id ?? "");
  const antecedente = !!consolidacion.data?.modalidad && consolidacion.data.cancelado;
  const destinoComplementario = consolidacion.data?.modalidad === "complementaria" && !antecedente;
  return { consolidacion, antecedente, destinoComplementario, puedeEditarExpediente: canEdit && !antecedente };
}

function estadosDetalle(embarque: ReturnType<typeof useEmbarqueResumen>["embarque"]) {
  if (!embarque) return { estadoVisual: null, siguienteEstado: null };
  const estadoVisual = calcularEstadoEmbarque(embarque.modo, embarque.tipo, embarque.etd,
    embarque.eta, embarque.estado, embarque.fecha_llegada_real);
  return { estadoVisual, siguienteEstado: estadoVisual ? getSiguienteEstado(estadoVisual) : null };
}

function useDialogoBaja(puedeEditar: boolean, esAdministrador: boolean, consultaVigente: boolean) {
  const [parametros, cambiarParametros] = useSearchParams();
  const [dialogEliminarAbierto, setDialogEliminarAbierto] = useState(false);
  const revisarBaja = parametros.get('accion') === 'revisar-baja';
  const puedeRevisarBaja = puedeEditar && esAdministrador && consultaVigente;
  function cambiarDialogoBaja(abierto: boolean) {
    setDialogEliminarAbierto(abierto);
    if (!abierto && revisarBaja) {
      cambiarParametros(prev => {
        const siguiente = new URLSearchParams(prev);
        siguiente.delete('accion');
        return siguiente;
      }, { replace: true });
    }
  }
  return { abierto: dialogEliminarAbierto || (revisarBaja && puedeRevisarBaja), cambiarDialogoBaja };
}

/**
 * v13.309.24 · Ítem 3.5 auditoría 3: se movió la data-fetching y el cómputo de
 * `financials`/`docHandlers` a `useEmbarqueDetalleTabsData` (dentro de Tabs).
 * La ruta ahora sólo orquesta el header (embarque + estado + diálogos globales).
 * `useEmbarqueEstadoActions` reemplaza a `useEmbarqueDetalleActions` para evitar
 * instanciar mutaciones de documentos aquí — ésas viven exclusivamente en Tabs.
 */
export default function EmbarqueDetalle() {
  const { id } = useParams();
  const { canEdit, role } = usePermissions();
  const { state } = useLocation();
  const { activeTab, setActiveTab } = useTabsParam(TABS_VALIDOS, "resumen", "tab", TABS_LEGACY, state);

  const { embarque, isLoading, error, refetch } = useEmbarqueResumen(id);
  const { consolidacion, antecedente, destinoComplementario, puedeEditarExpediente } = useDetalleConsolidacion(embarque, canEdit);
  const expediente = embarque?.expediente;
  const [idBorradorTracking, setIdBorradorTracking] = useState<string | null>(null);
  const trackingModificado = idBorradorTracking === id;
  const onTrackingDirtyChange = useCallback((dirty: boolean) => {
    setIdBorradorTracking((actual) => dirty ? id ?? null : actual === id ? null : actual);
  }, [id]);
  const { guardDialog, confirmarSalida, ...borradorNota } = useBorradorNotaEmbarque(id, expediente, trackingModificado);
  const confirmarDescarteTracking = (accion: () => void) => {
    if (trackingModificado) confirmarSalida(accion);
    else accion();
  };
  const cambiarTab = (tab: string) => {
    if (tab !== activeTab) confirmarDescarteTracking(() => setActiveTab(tab));
  };
  const etiquetas = useEtiquetasMargen(id ? [id] : []);
  useRegisterBreadcrumbLabel(id, embarque?.expediente);
  // UIA-12: la pestaña se distingue por folio (antes quedaba el título del landing).
  useDocumentTitle(expediente ? `Embarque ${expediente}` : "Embarque");


  const esAdministrador = puedeAdministrarEmbarque(role);
  const dialogoBaja = useDialogoBaja(puedeEditarExpediente, esAdministrador, consolidacion.isSuccess);
  const [dialogDuplicarAbierto, setDialogDuplicarAbierto] = useState(false);

  const { handleCompartirTracking, handleRevocarTracking, tieneLinkActivo, avisoEnlace,
    cerrarAvisoEnlace, isPending: trackingPending } = useEmbarqueDetalleTracking(embarque?.id);

  if (!isLoading && !error && !embarque) return <NotFoundState />;

  const { estadoVisual, siguienteEstado } = estadosDetalle(embarque);

  return (
    <PageContainer>
      {guardDialog}
      <EnlaceTrackingCopiadoDialog aviso={avisoEnlace} onClose={cerrarAvisoEnlace} />
      <CargaGuard
        isLoading={isLoading}
        isError={!!error}
        onRetry={() => refetch()}
        errorTitle="No pudimos cargar el embarque"
        errorDescription="La información del embarque está tardando demasiado en cargar. Revisa tu conexión y reintenta."
      >
        {isLoading || !embarque || !estadoVisual ? (
          <LoadingState />
        ) : (
          <>
            <EmbarqueDetalleHeader
              embarque={embarque}
              embarqueId={embarque.id}
              estadoVisual={estadoVisual}
              siguienteEstado={siguienteEstado}
              canEdit={puedeEditarExpediente}
              antecedente={antecedente}
              trackingPending={trackingPending}
              tieneLinkActivo={tieneLinkActivo}
              onCompartirTracking={handleCompartirTracking}
              onRevocarTracking={handleRevocarTracking}
              onAbrirEliminar={() => confirmarSalida(() => dialogoBaja.cambiarDialogoBaja(true))}
              onAbrirDuplicar={() => confirmarSalida(() => setDialogDuplicarAbierto(true))}
              onNavigateTab={cambiarTab}
              confirmarSalida={confirmarSalida}
            />

            <AvisoConsolidacion org={embarque.organization_id} id={embarque.id} consulta={consolidacion}
              puedeFusionar={esAdministrador && embarque.estado === "Cerrado"} />
            {esAdministrador && <SeguimientoAuditoria key={embarque.id} embarque={embarque.id} />}
            <AprobacionMargenBorrador id={embarque.id} estado={embarque.estado} canEdit={canEdit} />
            <DemorasPorAutorizar embarqueId={embarque.id} />
            <EtiquetaMargenBajo data={etiquetas.data?.[embarque.id]} detalle />
            {etiquetas.isError && (
              <Alert variant="warning">
                <AlertTriangle className="size-4" />
                <AlertDescription>No se pudo consultar la etiqueta ni el autorizador del margen.</AlertDescription>
              </Alert>
            )}
            <DialogEliminarEmbarque embarque={embarque}
              open={dialogoBaja.abierto} onOpenChange={dialogoBaja.cambiarDialogoBaja} />
            <DialogDuplicarEmbarque embarque={embarque} open={dialogDuplicarAbierto} onOpenChange={setDialogDuplicarAbierto} />

            <EmbarqueDetalleTabs
              embarque={embarque}
              embarqueId={embarque.id}
              activeTab={activeTab}
              setActiveTab={cambiarTab}
              trackingGuard={{ onDirtyChange: onTrackingDirtyChange, confirmarDescarte: confirmarDescarteTracking }}
              estadoVisual={estadoVisual}
              canEdit={puedeEditarExpediente}
              antecedente={antecedente}
              destinoComplementario={destinoComplementario}
              borradorNota={borradorNota}
            />
          </>
        )}
      </CargaGuard>
    </PageContainer>
  );
}
