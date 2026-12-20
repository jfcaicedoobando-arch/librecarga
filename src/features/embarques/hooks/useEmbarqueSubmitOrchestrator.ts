/**
 * Orquestador del submit de "Nuevo embarque".
 *
 * Encapsula la cadena:
 *   resolverExpediente → subirDocumentos → createEmbarque
 *   → invalidar cotizaciones (el trigger `sync_cotizacion_embarque_link` enlaza
 *   `embarque_id` y promueve sólo al confirmar) → registrarActividad
 *
 * Extraído de useNuevoEmbarqueWizard (v8.79) para separar la orquestación
 * de side-effects de la gestión de estado del wizard.
 */
import { useCallback, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { useAuth } from "@/lib/contexts/AuthContext";
import { useRegistrarActividad } from "@/features/auditoria";
import {
  useCreateEmbarque,
  type ExpedienteCliente,
} from "@/features/embarques/hooks/useEmbarques";
import type { CotizacionRow } from "@/features/cotizacion/hooks";
import {
  subirDocumentosEmbarque,
} from "@/features/embarques/services";
import {
  buildBitacoraDetalles,
} from "@/features/embarques/domain/embarqueWizard";
import {
  deriveContenedoresPayload,
  reportPhaseError,
} from "./useEmbarqueSubmitOrchestrator.helpers";
import { getErrorMessage } from "@/lib/errors";
import { useStableRequestId } from "@/lib/idempotency";
import { expedienteBorrador, payloadBorrador } from "./useEmbarqueSubmitOrchestrator.payload";
import type { Tables } from "@/integrations/supabase/types";
import type { DocumentoChecklist } from "@/types/documentoChecklist";
import type { ConceptoVentaLocal, ConceptoCostoLocal } from "@/types/concepto";
import type { ContenedorBorrador } from "@/features/embarques/types/contenedor";
import type { useEmbarqueForm } from "@/features/embarques/hooks/useEmbarqueForm";

type ContactoRow = Pick<Tables<"contactos_cliente">, "id" | "nombre" | "tipo" | "pais">;
type ProveedorRow = { id: string; nombre: string };
type ModoExpediente = "nuevo" | "existente";
type EmbarqueFormApi = ReturnType<typeof useEmbarqueForm>;

export interface SubmitOrchestratorParams {
  /** Valores actuales del formulario (RHF.getValues()). */
  values: { modo: string; tipo: string; blMaster: string; tipoServicio?: string; contenedores?: ContenedorBorrador[]; pesoKg?: number | string; volumenM3?: number | string; piezas?: number | string };
  modoExpediente: ModoExpediente;
  expedienteSeleccionado: ExpedienteCliente | null;
  cotizacionVinculada: CotizacionRow | null;
  contactos: ContactoRow[];
  selectedClienteNombre: string;
  proveedoresDb: ProveedorRow[];
  documentosArchivos: Record<string, File>;
  // Builders inyectados desde useEmbarqueForm (tipos reales)
  buildEmbarquePayload: EmbarqueFormApi["buildEmbarquePayload"];
  buildConceptosVentaPayload: EmbarqueFormApi["buildConceptosVentaPayload"];
  buildConceptosCostoPayload: EmbarqueFormApi["buildConceptosCostoPayload"];
  getDocumentosChecklist: (modo: string) => DocumentoChecklist[];
  conceptosVenta: ConceptoVentaLocal[];
  conceptosCosto: ConceptoCostoLocal[];
}


export function useEmbarqueSubmitOrchestrator() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const queryClient = useQueryClient();
  const createEmbarque = useCreateEmbarque();
  const registrarActividad = useRegistrarActividad();
  const reqId = useStableRequestId();
  const inFlightRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);

  const submit = useCallback(
    async (p: SubmitOrchestratorParams): Promise<boolean> => {
      if (inFlightRef.current) return false;
      inFlightRef.current = true;
      setSubmitting(true);
      try {
        // Un nuevo expediente definitivo se asigna al confirmar, no al capturar
        // un borrador. El requestId mantiene estable la carpeta de documentos.
        let expediente: string;
        try {
          expediente = expedienteBorrador(p);
        } catch (err) {
          return reportPhaseError(undefined, "Selecciona el expediente existente", err);
        }
        const carpetaDocumentos = expediente || `borrador-${reqId.get()}`;

        // Fase 2: subir documentos
        let docPayload;
        try {
          docPayload = await subirDocumentosEmbarque(
            carpetaDocumentos,
            p.getDocumentosChecklist(p.values.modo),
            p.documentosArchivos,
          );
        } catch (err: unknown) {
          return reportPhaseError(undefined, "Error: subida de documentos", err);
        }

        // Fase 3: crear embarque
        let embarqueCreadoId: string | null = null;
        try {
          const embarquePayload = payloadBorrador(p, expediente, user?.email);
          const created = await createEmbarque.mutateAsync({
            embarque: embarquePayload,
            conceptosVenta: p.buildConceptosVentaPayload(p.conceptosVenta),
            conceptosCosto: p.buildConceptosCostoPayload(p.conceptosCosto, p.proveedoresDb),
            documentos: docPayload,
            contenedores: deriveContenedoresPayload(p.values),
            requestId: reqId.get(),
          });
          embarqueCreadoId = created?.id ?? null;
          reqId.reset();
        } catch (err: unknown) {
          notifyError(undefined, { phase: "guardado del embarque", message: getErrorMessage(err), error: err, method: "USE_EMBARQUE_SUBMIT_ORCHESTRATOR" });
          return false;
        }

        // Fase 4: el trigger `sync_cotizacion_embarque_link` enlaza `embarque_id`
        // al crear el borrador y sólo promueve la cotización a "En operación"
        // cuando el embarque pasa a un estado operativo. Aquí sólo refrescamos
        // la caché de cotizaciones.
        if (p.cotizacionVinculada) {
          queryClient.invalidateQueries({ queryKey: queryKeys.cotizaciones.all });
        }

        // Fase 5: bitácora (no bloqueante)
        registrarActividad.mutate({
          accion: "crear",
          modulo: "embarques",
          entidad_id: embarqueCreadoId ?? undefined,
          entidad_nombre: expediente,
          detalles: buildBitacoraDetalles({
            modo: p.values.modo,
            tipo: p.values.tipo,
            clienteNombre: p.selectedClienteNombre,
            cotizacionFolio: p.cotizacionVinculada?.folio ?? null,
            modoExpediente: p.modoExpediente,
          }),
        });

        notifySuccess(undefined, {
          title: "Borrador de embarque creado",
          description: "Completa los datos operativos y confirma para iniciar el seguimiento.",
          action: embarqueCreadoId ? {
            label: "Abrir borrador",
            onClick: () => navigate(`/embarques/${embarqueCreadoId}`),
          } : undefined,
        });
        navigate("/embarques");
        return true;
      } finally {
        inFlightRef.current = false;
        setSubmitting(false);
      }
    },
    [queryClient, createEmbarque, registrarActividad, navigate, user?.email, reqId],
  );

  return {
    submit,
    isPending: submitting || createEmbarque.isPending,
  };
}
