import { ERROR_CODES } from "@/lib/domain/errorCatalog";
/**
 * Hook compartido para descargar el PDF de una proforma.
 * Centraliza la carga de embarque + cliente + conceptos (regulares o consolidados)
 * y la invocación del generador, eliminando duplicación entre TabFacturacion y TabProformas.
 */
import { useState, useCallback } from "react";
import type { generarPdfProforma } from "@/generators/proformaPdf";
import { useTasaIVA } from "@/features/catalogos/hooks/useTasaIVA";
import {
  fetchClienteParaPdf,
  fetchConceptosConsolidados,
  fetchConceptosFiscalesParaPdf,
  fetchConceptosProforma,
  fetchEmbarqueParaPdf,
  type ProformaRow,
} from "@/features/proformas/services";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { getErrorMessage } from "@/lib/errors";

interface ProformaInput {
  id: string;
  embarque_id: string | null;
  cliente_id: string;
  es_consolidada: boolean | null;
}

interface Options {
  /** Si se provee, evita la carga del embarque (usar cuando el caller ya lo tiene). */
  embarqueOverride?: Parameters<typeof generarPdfProforma>[0]["embarque"];
}

export function useDescargarProformaPdf() {
  const tasaIva = useTasaIVA();
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const descargar = useCallback(
    async (proforma: ProformaInput & ProformaRow, opts: Options = {}) => {
      setDownloadingId(proforma.id);
      try {
        const esConsolidada = !!proforma.es_consolidada;
        const embarquePromise = opts.embarqueOverride
          ? Promise.resolve(opts.embarqueOverride)
          : proforma.embarque_id
            ? fetchEmbarqueParaPdf(proforma.embarque_id)
            : Promise.resolve(null);

        const [embarque, cliente, conceptos, consolidados] = await Promise.all([
          embarquePromise,
          fetchClienteParaPdf(proforma.cliente_id),
          esConsolidada ? Promise.resolve([]) : cargarConceptosPdf(proforma),
          esConsolidada ? fetchConceptosConsolidados(proforma.id) : Promise.resolve([]),
        ]);

        if (!embarque) {
          notifyError(undefined, { title: "No se pudo cargar el embarque asociado", method: "USE_DESCARGAR_PROFORMA_PDF", errorCode: ERROR_CODES.VALIDATION_FAILED });
          return;
        }

        const { generarPdfProforma } = await import("@/generators/proformaPdf");
        await generarPdfProforma({
          proforma,
          embarque,
          conceptos,
          cliente,
          tasaIva,
          conceptosConsolidados: consolidados,
        });
        notifySuccess(undefined, { title: "Proforma PDF descargada" });
      } catch (e) {
        notifyError(undefined, { title: `Error al generar PDF: ${getErrorMessage(e)}`, error: e, method: "USE_DESCARGAR_PROFORMA_PDF" });
      } finally {
        setDownloadingId(null);
      }
    },
    [tasaIva],
  );

  return { descargar, downloadingId };
}

function cargarConceptosPdf(proforma: ProformaRow) {
  return proforma.evaluacion_fiscal != null ? fetchConceptosFiscalesParaPdf(proforma) : fetchConceptosProforma(proforma.id);
}
