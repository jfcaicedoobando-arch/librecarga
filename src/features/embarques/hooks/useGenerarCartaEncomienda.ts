/**
 * Genera la carta encomienda de un embarque: lee los datos guardados, valida
 * lo que exige la plantilla de la naviera y, si todo está completo, descarga
 * el PDF con la hoja membretada y la firma de la organización.
 */
import { useCallback, useState } from "react";
import {
  MENSAJE_NAVIERA_SIN_PLANTILLA,
  NAVIERA_CARTA_LABEL,
  faltantesCartaEncomienda,
  resolverNavieraCarta,
  variablesCartaEncomienda,
  type FaltanteCarta,
  type NavieraCarta,
} from "@/features/embarques/domain/cartaEncomienda";
import {
  fetchArchivosCartaEncomienda,
  fetchDatosCartaEncomienda,
} from "@/features/embarques/services/cartaEncomienda";
import { hoyMx } from "@/lib/date/hoyMx";
import { getErrorMessage } from "@/lib/errors";
import { ERROR_CODES } from "@/lib/domain/errorCatalog";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { registrarActividad } from "@/services/bitacora/registrar";

export interface FaltantesCartaEstado {
  naviera: NavieraCarta;
  faltantes: FaltanteCarta[];
}

export function useGenerarCartaEncomienda(embarqueId: string, expediente: string) {
  const [generando, setGenerando] = useState(false);
  const [pendientes, setPendientes] = useState<FaltantesCartaEstado | null>(null);

  const generar = useCallback(async () => {
    setGenerando(true);
    try {
      const datos = await fetchDatosCartaEncomienda(embarqueId);
      const naviera = resolverNavieraCarta(datos.navieraCodigo, datos.navieraNombre);
      if (!naviera) {
        notifyError(undefined, {
          title: MENSAJE_NAVIERA_SIN_PLANTILLA,
          method: "USE_GENERAR_CARTA_ENCOMIENDA_NAVIERA",
          errorCode: ERROR_CODES.VALIDATION_FAILED,
        });
        return;
      }
      const faltantes = faltantesCartaEncomienda(naviera, datos);
      if (faltantes.length > 0) {
        setPendientes({ naviera, faltantes });
        return;
      }
      const archivos = await fetchArchivosCartaEncomienda(datos.organizationId);
      const { generarCartaEncomiendaPdf } = await import("@/generators/cartaEncomiendaPdf");
      await generarCartaEncomiendaPdf({
        naviera,
        variables: variablesCartaEncomienda(naviera, datos, hoyMx()),
        ...archivos,
      });
      notifySuccess(undefined, { title: `Carta encomienda de ${NAVIERA_CARTA_LABEL[naviera]} descargada` });
      void registrarActividad({
        modulo: "embarques",
        accion: "generar_carta_encomienda",
        entidadId: embarqueId,
        entidadNombre: expediente,
        detalles: { naviera: NAVIERA_CARTA_LABEL[naviera] },
        organizationId: datos.organizationId,
      });
    } catch (e) {
      notifyError(undefined, {
        title: "No se pudo generar la carta encomienda",
        description: getErrorMessage(e),
        error: e,
        method: "USE_GENERAR_CARTA_ENCOMIENDA",
      });
    } finally {
      setGenerando(false);
    }
  }, [embarqueId, expediente]);

  return { generar, generando, pendientes, cerrarPendientes: () => setPendientes(null) };
}
