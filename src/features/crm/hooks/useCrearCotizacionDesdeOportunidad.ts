import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  insertCotizacionDesdeOportunidad,
  actualizarEtapaOportunidad,
  type CrearCotizacionDesdeOpInput,
} from "@/features/crm/services";
import { generarFolioCotizacion } from "@/features/cotizacion/services/queries";
import { useAuth } from "@/lib/contexts/AuthContext";
import { queryKeys } from "@/lib/query";
import { notifyError } from "@/lib/ui/appFeedback";
import { getErrorMessage } from "@/lib/errors";
import { mapModoCrmACotizacion, type ModoCotizacion } from "@/features/crm/domain/modoCotizacion";

interface UseCrearCotizacionDesdeOpInput {
  oportunidad: CrearCotizacionDesdeOpInput["oportunidad"] & {
    etapa_id: string;
    modo: string;
  };
  modo?: ModoCotizacion;
  etapaCotizandoId?: string;
  etapaCotizandoProbabilidad?: number;
}

export function useCrearCotizacionDesdeOportunidad() {
  const qc = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (input: UseCrearCotizacionDesdeOpInput) => {
      const folio = await generarFolioCotizacion();
      // CRM-P1.3: nunca asumir "Marítimo". Si el CRM trae un valor que no es
      // un modo reconocible (p. ej. "FCL"), se pide selección explícita en el
      // cotizador en vez de clasificar mal la operación.
      const modo = input.modo ?? mapModoCrmACotizacion(input.oportunidad.modo);
      if (!modo) {
        throw new Error(
          `El modo de transporte de la oportunidad ("${input.oportunidad.modo || "sin capturar"}") no corresponde a Marítimo, Aéreo, Terrestre ni Multimodal. Corrígelo en la oportunidad o crea la cotización eligiendo el modo.`,
        );
      }
      const cot = await insertCotizacionDesdeOportunidad({
        folio,
        modo,
        oportunidad: input.oportunidad,
        operador: user?.email ?? "",
      });
      // v13.823.32: la cotización YA quedó creada. Si mover la etapa falla no
      // podemos anunciar fracaso (el reintento generaba duplicados): avisamos
      // aparte y devolvemos la cotización.
      let avisoEtapa: string | null = null;
      if (
        input.etapaCotizandoId &&
        input.oportunidad.etapa_id !== input.etapaCotizandoId
      ) {
        try {
          await actualizarEtapaOportunidad(
            input.oportunidad.id,
            input.etapaCotizandoId,
            input.etapaCotizandoProbabilidad ?? 0,
          );
        } catch (err) {
          avisoEtapa = getErrorMessage(err);
        }
      }
      return { id: cot.id, folio: cot.folio, reutilizada: cot.reutilizada, avisoEtapa };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.crm.oportunidades.all });
      qc.invalidateQueries({ queryKey: queryKeys.crm.opCotizaciones.all });
      // v13.823.79: el dashboard y "Cotizaciones sin respuesta" quedaban stale
      // porque el movimiento de etapa usa el servicio directo, no el hook.
      qc.invalidateQueries({ queryKey: queryKeys.crm.dashboardAll });
      // v13.823.94: "Qué hacer ahora" (NBA) leía señales de hasta 60s.
      qc.invalidateQueries({ queryKey: queryKeys.crm.nbaSignalsAll });
      // Ambos límites tienen consumidores reales: el tablero (5, 5) vía
      // `useCrmInicioVM` y "Next best actions" (5, 10) vía `useNextBestActions`.
      qc.invalidateQueries({
        queryKey: queryKeys.crm.cotizacionesSinRespuesta(5, 5, user?.id),
      });
      qc.invalidateQueries({
        queryKey: queryKeys.crm.cotizacionesSinRespuesta(5, 10, user?.id),
      });
      // El éxito se notifica en el call-site (`useOportunidadDetalleActions`)
      // con el folio y la navegación, para evitar un doble toast. El aviso de
      // etapa fallida viaja en `data.avisoEtapa` y se muestra desde allí.
    },

    onError: (error: Error) => {
      notifyError(undefined, { title: "No se pudo crear cotización desde oportunidad", description: getErrorMessage(error), error, method: "CREATE_COTIZACION_FROM_OP" });
    },
  });
}
