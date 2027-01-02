/**
 * Bloque S — Pestaña de cierre financiero del embarque.
 * Orquesta validación + acciones de cierre/reapertura.
 *
 * v13.56.6 — paso 15: checklist e historial extraídos a subcomponentes
 * presentacionales en `components/cierre/`.
 */
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip";
import { Lock, Unlock } from "lucide-react";
import {
  useCerrarEmbarque,
  useCierreLog,
  useReabrirEmbarque,
  useValidacionCierre,
} from "@/features/embarques/hooks/useCierreEmbarque";
import { resolverAccionesCierre } from "../domain/accionesCierre";
import { useCierreDialog } from "@/features/embarques/hooks/useCierreDialog";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import { useSinComisionEmbarque } from "@/features/embarques/hooks/useSinComisionEmbarque";
import { CierreChecklistCard } from "./cierre/CierreChecklistCard";
import { AlmacenajeCierreResumen } from "@/features/almacenaje";
import { CierreHistorialCard } from "./cierre/CierreHistorialCard";
import { CerrarEmbarqueDialog, ReabrirEmbarqueDialog } from "./cierre/CierreDialogs";
import { CIERRE_PERMISO_COPY } from "./cierre/cierrePermisoCopy";
import { sincronizarCheckDocumentosCierre } from "../utils/cierreDocsSync";
import type { VerificacionDocumentalPendiente } from "../hooks/useDocsFaltantesParaEstado";

interface Props {
  embarqueId: string;
  estatus: string;
  modo?: string;
  /** v13.385.0 — Expediente, usado por los enlaces del checklist. */
  expediente?: string;
  /**
   * v13.823.370 (P2-5) — Cuántos requisitos documentales existen (excluye
   * "No aplica"). Con 0 el check documental se muestra neutral en vez de verde.
   */
  docsRequeridos?: number;
  docsFaltantes?: string[];
  sinVerificar?: VerificacionDocumentalPendiente;
  mostrarTabsFinancieras?: boolean;
  antecedente?: boolean;
}

// eslint-disable-next-line complexity
export function TabCierre({
  embarqueId, estatus, modo, expediente, docsRequeridos, docsFaltantes, mostrarTabsFinancieras, sinVerificar, antecedente,
}: Props) {
  const validacion = useValidacionCierre(embarqueId);
  const historial = useCierreLog(embarqueId);
  const cerrarMut = useCerrarEmbarque(embarqueId);
  const reabrirMut = useReabrirEmbarque(embarqueId);
  const { canCerrarEmbarque, isAdmin, isSuperAdmin, role } = usePermissions();
  const puedeVerPnl = mostrarTabsFinancieras ?? role !== "coordinador_logistico";
  const canVerComisiones = hasRouteAccess(role, "/comisiones");
  const { data: comisionEstado } = useSinComisionEmbarque(embarqueId);

  const dlg = useCierreDialog();
  const validando = validacion.isLoading || validacion.isFetching;
  const resultadoVigente = validando || validacion.isError || sinVerificar ? undefined : validacion.data;
  const checks = sincronizarCheckDocumentosCierre(resultadoVigente?.checks ?? [], docsFaltantes);
  const { esCerrado, listoParaCierre, puedeReabrir, pendientes, ofrecerCierre, cierreDisponible, cierreForzado } =
    resolverAccionesCierre({
      estatus, autorizado: canCerrarEmbarque, administrador: !antecedente && (isAdmin || isSuperAdmin), validacion: resultadoVigente,
    });
  const puedeConfirmarCierre = cierreForzado
    ? dlg.confirmText === "FORZAR CIERRE" : cierreDisponible && dlg.puedeConfirmarCerrar;

  return (
    <div className="space-y-6">
      {esCerrado ? (
        <Alert variant="default" className="border-primary/40">
          <Lock className="h-4 w-4" />
          <AlertTitle>Embarque cerrado</AlertTitle>
          <AlertDescription>
            Las ediciones de costos, ventas, documentos, facturas y pagos están bloqueadas.
            La comisión devengada se marcó como definitiva.
          </AlertDescription>
        </Alert>
      ) : !listoParaCierre ? (
        <Alert variant="warning">
          <AlertTitle>Aún no se puede cerrar</AlertTitle>
          <AlertDescription>
            {modo?.toLowerCase() === "marítimo" ? (
              <>El embarque <strong>marítimo</strong> debe llegar a <strong>EIR</strong> (recibo de intercambio de equipo) o <strong>Por liquidar</strong> para ejecutar el cierre.</>
            ) : (
              <>El embarque debe estar en <strong>Entregado</strong> o <strong>Por liquidar</strong> para ejecutar el cierre.</>
            )}
          </AlertDescription>

        </Alert>
      ) : null}

      <AlmacenajeCierreResumen embarqueId={embarqueId} />

      <CierreChecklistCard
        isLoading={validando}
        falloConsulta={validacion.isError ? {
          reintentando: validacion.isFetching,
          reintentar: () => void validacion.refetch(),
        } : undefined}
        checks={checks}
        embarqueId={embarqueId}
        expediente={expediente}
        informativo={esCerrado}
        sinComision={comisionEstado?.efectivo ?? false}
        sinRequisitosDocumentales={docsRequeridos === 0 && !(docsFaltantes && docsFaltantes.length > 0)}
        mostrarTabsFinancieras={puedeVerPnl}
        canVerComisiones={canVerComisiones}
      />

      <div className="flex flex-wrap items-center gap-2">
        {ofrecerCierre && (() => {
          const disabled = !cierreDisponible || cerrarMut.isPending;
          const motivo = !listoParaCierre
            ? (modo?.toLowerCase() === "marítimo"
                ? "El embarque debe estar en EIR o Por liquidar para cerrar."
                : "El embarque debe estar en Entregado o Por liquidar para cerrar.")

            : pendientes > 0
              ? `Faltan ${pendientes} pendiente${pendientes === 1 ? "" : "s"} del checklist.`
              : null;
          const btn = (
            <Button
              onClick={() => dlg.setOpenCerrar(true)}
              disabled={disabled}
            >
              <Lock className="mr-2 h-4 w-4" />
              Cerrar embarque
            </Button>
          );
          if (!disabled || !motivo) return btn;
          return (
            <TooltipProvider delayDuration={150}>
              <Tooltip>
                <TooltipTrigger asChild><span tabIndex={0}>{btn}</span></TooltipTrigger>
                <TooltipContent side="top" className="max-w-xs text-body-sm">{motivo}</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          );
        })()}
        {cierreForzado && <Button variant="destructive" onClick={() => dlg.setOpenCerrar(true)} disabled={cerrarMut.isPending}>
          Forzar cierre
        </Button>}
        {!esCerrado && !canCerrarEmbarque && (
          <p className="text-body-sm text-muted-foreground">
            {CIERRE_PERMISO_COPY}
          </p>
        )}
        {puedeReabrir && (
          <Button variant="outline" onClick={() => dlg.setOpenReabrir(true)} disabled={reabrirMut.isPending}>
            <Unlock className="mr-2 h-4 w-4" />
            Reabrir embarque
          </Button>
        )}
      </div>

      <CierreHistorialCard
        log={historial.data ?? []}
        isLoading={historial.isLoading}
        falloConsulta={historial.isError ? {
          reintentando: historial.isFetching, reintentar: () => void historial.refetch(),
        } : undefined}
      />

      <CerrarEmbarqueDialog
        open={dlg.openCerrar}
        onOpenChange={dlg.setOpenCerrar}
        confirmText={dlg.confirmText}
        onConfirmTextChange={dlg.setConfirmText}
        forzado={cierreForzado}
        puedeConfirmar={puedeConfirmarCierre}
        sinVerificar={sinVerificar}
        isPending={cerrarMut.isPending}
        onConfirm={() => {
          if (puedeConfirmarCierre) cerrarMut.mutate(cierreForzado ? dlg.confirmText : undefined, { onSuccess: dlg.resetCerrar });
        }}
      />

      <ReabrirEmbarqueDialog
        open={dlg.openReabrir}
        onOpenChange={dlg.setOpenReabrir}
        motivo={dlg.motivoReapertura}
        onMotivoChange={dlg.setMotivoReapertura}
        puedeConfirmar={dlg.puedeConfirmarReabrir}
        isPending={reabrirMut.isPending}
        onConfirm={() => {
          if (puedeReabrir && dlg.puedeConfirmarReabrir) reabrirMut.mutate(dlg.motivoReapertura, { onSuccess: dlg.resetReabrir });
        }}
      />
    </div>
  );
}
