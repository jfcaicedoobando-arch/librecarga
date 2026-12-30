import { useAuth } from "@/lib/contexts/AuthContext";
import { useRegistrarActividad } from "@/features/auditoria";
import { getErrorMessage } from "@/lib/errors";
import { useAvanzarEstadoEmbarque, type EmbarqueRow } from "@/features/embarques/hooks/useEmbarques";
import { useEmbarqueConceptosVenta } from "@/features/embarques/hooks/useEmbarqueQueries";
import { useDocsFaltantesParaEstado } from "@/features/embarques/hooks/useDocsFaltantesParaEstado";
import { useContenedoresEmbarque } from "@/features/embarques/hooks/useContenedoresEmbarque";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { notifyError, notifySuccess, notifyWarning } from "@/lib/ui/appFeedback";
import { labelExpediente } from "@/lib/domain/labelExpediente";
import { useState, useCallback, useRef } from "react";
import { scopeDePayload, usePayloadRequestId } from "@/lib/idempotency";
import {
  getSiguienteEstado,
  clasificarBloqueoAvance,
  clasificarAvanceError,
  faltantesParaConfirmado,
  faltantesDesdeErrorConfirmado,
} from "./useEmbarqueEstadoActions.helpers";
import { useAutoSyncEstadoEmbarque, useCierreGate } from "./useEmbarqueEstadoActions.internals";
import { useValidacionCierre } from "./useCierreEmbarque";
import { useEmbarqueReabrirCancelar } from "./useEmbarqueReabrirCancelar";

export { getSiguienteEstado } from "./useEmbarqueEstadoActions.helpers";

/**
 * Hook focalizado en la sincronización + avance de estado del embarque.
 * Candado de documentos al avanzar (bloqueante en estados avanzados, suave en
 * Confirmado/En Tránsito). Cierre: validación dura por rol + checklist.
 */
export function useEmbarqueEstadoActions(embarque: EmbarqueRow | undefined, id: string | undefined) {
  const { user } = useAuth();
  const registrarActividad = useRegistrarActividad();
  const avanzarEstado = useAvanzarEstadoEmbarque();
  const reqIdAvance = usePayloadRequestId();
  const siguienteEstado = embarque ? getSiguienteEstado(embarque.estado) : null;
  const conceptosQuery = useEmbarqueConceptosVenta(siguienteEstado === "Cerrado" ? id : undefined);
  const conceptosVenta = conceptosQuery.data ?? [];
  const { data: contenedores = [] } = useContenedoresEmbarque(siguienteEstado === "Confirmado" ? id : undefined);
  const { isAdmin, canEditOperations, isSuperAdmin } = usePermissions();
  const puedeSincronizarEstado = isAdmin || isSuperAdmin || canEditOperations;

  const { faltantes: docsFaltantes, bloqueante: docsBloqueantes, sinVerificar } =
    useDocsFaltantesParaEstado(id, siguienteEstado);

  const cierre = useCierreGate(siguienteEstado, id);
  const { data: cierreCheck } = useValidacionCierre(id);
  const tieneDeudaPendiente = (cierreCheck?.checks ?? []).some(
    (c) => (c.regla === "cxc_sin_pendientes" || c.regla === "cxp_sin_pendientes") && !c.ok,
  );

  const usuarioEmail = user?.email ?? "";
  useAutoSyncEstadoEmbarque(embarque, puedeSincronizarEstado && !sinVerificar, usuarioEmail);

  const { handleReabrir, reabrirEmbarque, handleCancelar } =
    useEmbarqueReabrirCancelar(embarque, id, usuarioEmail);

  const conceptosSinProforma = conceptosVenta.filter(
    (c) => c.estado_facturacion !== "en_proforma",
  ).length;

  const faltantesConfirmado = embarque && siguienteEstado === "Confirmado"
    ? faltantesParaConfirmado(embarque, contenedores.length)
    : [];

  const [warnCierreOpen, setWarnCierreOpen] = useState(false);
  const [warnDocsOpen, setWarnDocsOpen] = useState(false);
  const fechaPendiente = useRef<string | undefined>(undefined);
  const [blockDocsOpen, setBlockDocsOpen] = useState(false);
  const [blockFechaLlegadaOpen, setBlockFechaLlegadaOpen] = useState(false);

  const notificarErrorAvance = useCallback((err: unknown, estadoActual: string, siguiente: string) => {
    const msg = getErrorMessage(err);
    const kind = clasificarAvanceError(msg);
    if (kind === "block_docs") { setBlockDocsOpen(true); return; }
    if (kind === "block_fecha_llegada") { setBlockFechaLlegadaOpen(true); return; }
    if (kind === "block_confirmado") {
      const detalle = faltantesDesdeErrorConfirmado(msg);
      notifyWarning(undefined, {
        title: "Aún falta información para confirmar",
        description: detalle
          ? `Captura estos datos y vuelve a intentar: ${detalle}.`
          : "Captura los datos pendientes del embarque y vuelve a intentar.",
      });
      return;
    }

    if (kind === "transicion_invalida") {
      notifyError(undefined, {
        title: "Transición de estado no permitida",
        description: `No se permite pasar de "${estadoActual}" a "${siguiente}". El estado del embarque pudo cambiar en otra sesión.`,
        error: err, method: "HANDLE_AVANZAR_ESTADO_TRANSICION",
        // P2-6.6: el aviso pedía "refrescar" sin darle al usuario cómo hacerlo.
        action: { label: "Recargar datos", onClick: () => { window.location.reload(); } },
      });
      return;
    }
    notifyError(undefined, { title: "Error al cambiar estado", description: msg, error: err, method: "HANDLE_AVANZAR_ESTADO" });
  }, []);

  const ejecutarAvance = useCallback(async (siguiente: string, fechaEntrega?: string): Promise<boolean> => {
    if (!embarque || !id || sinVerificar || siguiente !== siguienteEstado) return false;
    if (docsBloqueantes && docsFaltantes.length > 0) { setBlockDocsOpen(true); return false; }
    try {
      // O1.11: llave estable entre reintentos para no duplicar la transición.
      const resultado = await avanzarEstado.mutateAsync({
        embarqueId: id,
        nuevoEstado: siguiente,
        usuarioEmail,
        requestId: reqIdAvance.get(scopeDePayload([id, siguiente, fechaEntrega ?? ""])),
        ...(fechaEntrega ? { fechaEntrega } : {}),
      });
      if (resultado?.pendiente) {
        notifyWarning(undefined, { title: "Cambio de estado en proceso", description: "La solicitud anterior aún se está procesando. Espera unos segundos y vuelve a intentar." });
        return false;
      }
      reqIdAvance.reset();
      if (!resultado?.replay) {
        registrarActividad.mutate({
          accion: 'cambiar_estado', modulo: 'embarques',
          entidad_id: id, entidad_nombre: labelExpediente(embarque.expediente, embarque.id),
          detalles: { estado_anterior: embarque.estado, estado_nuevo: siguiente },
        });
      }
      notifySuccess(undefined, { title: `Estado actualizado a "${siguiente}"` });
      return true;
    } catch (err: unknown) {
      notificarErrorAvance(err, embarque.estado, siguiente);
      return false;
    }
  }, [embarque, id, sinVerificar, siguienteEstado, docsBloqueantes, docsFaltantes.length,
    avanzarEstado, usuarioEmail, registrarActividad, notificarErrorAvance, reqIdAvance]);

  const handleAvanzarEstado = async (fechaEntrega?: string): Promise<boolean> => {
    if (!embarque || !id || sinVerificar) return false;
    const siguiente = getSiguienteEstado(embarque.estado);
    if (!siguiente) return false;
    if (siguiente === "Confirmado") {
      const faltantes = faltantesParaConfirmado(embarque, contenedores.length);
      if (faltantes.length > 0) {
        // No es un error del sistema: es captura pendiente. Tono informativo,
        // sin "Ver detalles" ni requestId.
        notifyWarning(undefined, {
          title: "Aún falta información para confirmar",
          description: `Captura estos datos y vuelve a intentar: ${faltantes.join(", ")}.`,
        });
        return false;
      }
    }
    const bloqueo = clasificarBloqueoAvance({
      docsBloqueantes, docsFaltantesCount: docsFaltantes.length, siguiente,
      bloqueoCierreMotivo: cierre.motivo,
      fechaLlegadaReal: embarque.fecha_llegada_real ?? null,
    });
    if (bloqueo === "block_docs") { setBlockDocsOpen(true); return false; }
    if (bloqueo === "block_fecha_llegada") { setBlockFechaLlegadaOpen(true); return false; }
    if (bloqueo === "warn_docs") { fechaPendiente.current = fechaEntrega; setWarnDocsOpen(true); return false; }
    if (bloqueo === "gate_cierre") {
      notifyError(undefined, {
        title: cierre.motivo === "rol"
          ? "El cierre corresponde a coordinación o gerencia de operaciones, o a administración."
          : "Hay pendientes de cierre. Revisa la pestaña Cierre.",
        method: "GATE_CERRAR_EMBARQUE",
      });
      return false;
    }
    return await ejecutarAvance(siguiente, fechaEntrega);
  };

  const confirmarCierreSinProforma = useCallback(async () => {
    if (sinVerificar) return;
    setWarnCierreOpen(false);
    await ejecutarAvance("Cerrado");
  }, [ejecutarAvance, sinVerificar]);

  const confirmarAvanceConDocsPendientes = useCallback(async () => {
    if (!embarque || !siguienteEstado || sinVerificar) return;
    setWarnDocsOpen(false);
    const fecha = fechaPendiente.current;
    fechaPendiente.current = undefined;
    await ejecutarAvance(siguienteEstado, fecha);
  }, [embarque, siguienteEstado, sinVerificar, ejecutarAvance]);

  return {
    handleAvanzarEstado, avanzarEstado, handleReabrir, reabrirEmbarque,
    handleCancelar,
    tieneDeudaPendiente,
    warnCierreOpen, setWarnCierreOpen, confirmarCierreSinProforma, conceptosSinProforma,
    docsFaltantes, docsBloqueantes, faltantesConfirmado, sinVerificar,
    warnDocsOpen, setWarnDocsOpen, blockDocsOpen, setBlockDocsOpen,
    blockFechaLlegadaOpen, setBlockFechaLlegadaOpen,
    confirmarAvanceConDocsPendientes, siguienteEstado,
    cierreEsSiguiente: cierre.cierreEsSiguiente,
    rolPuedeCerrar: cierre.rolPuedeCerrar,
    cierrePuedeAvanzar: cierre.cierrePuedeAvanzar,
    cierreMotivoBloqueo: cierre.motivo,
  };
}
