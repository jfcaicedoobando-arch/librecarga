import type { EmbarqueRow } from "@/features/embarques/types/embarque";
import type { DocumentoEmbarqueRow } from "./useEmbarques";
import { useEmbarqueFinancials } from "./useEmbarqueFinancials";
import { useDocsFaltantesParaEstado } from "./useDocsFaltantesParaEstado";
import { useValidacionCierre } from "./useCierreEmbarque";
import { sincronizarCheckDocumentosCierre } from "../utils/cierreDocsSync";
import { getSiguienteEstado } from "./useEmbarqueEstadoActions.helpers";
import {
  useEmbarqueConceptosDetalle,
  useEmbarqueDocumentosDetalle,
  useEmbarqueFacturasDetalle,
  useEmbarqueNotasDetalle,
} from "./useEmbarqueDetalleSecciones";

const SIN_FILAS: never[] = [];

export function useEmbarqueDetalleTabsData(embarque: EmbarqueRow, activeTab: string) {
  const necesitaConceptos = activeTab === "costos" || activeTab === "pnl";
  const necesitaDocumentos = activeTab === "documentos" || activeTab === "cierre";
  const conceptos = useEmbarqueConceptosDetalle(embarque.id, necesitaConceptos);
  const documentos = useEmbarqueDocumentosDetalle(embarque.id, necesitaDocumentos);
  const facturas = useEmbarqueFacturasDetalle(embarque.id, activeTab === "facturacion");
  const notas = useEmbarqueNotasDetalle(embarque.id, activeTab === "notas");
  const conceptosVenta = conceptos.conceptosVenta ?? SIN_FILAS;
  const conceptosCosto = conceptos.conceptosCosto ?? SIN_FILAS;
  const financials = useEmbarqueFinancials({
    conceptosVenta, conceptosCosto,
    tipoCambioUSD: embarque.tipo_cambio_usd ?? 1,
    tipoCambioEUR: embarque.tipo_cambio_eur ?? 1,
  });
  const activeQuery = {
    costos: conceptos, pnl: conceptos,
    documentos, cierre: documentos, facturacion: facturas, notas,
  };
  return {
    conceptosVenta, conceptosCosto, financials,
    documentos: documentos.data ?? SIN_FILAS,
    facturas: facturas.data ?? SIN_FILAS,
    notas: notas.data ?? SIN_FILAS,
    query: activeQuery[activeTab as keyof typeof activeQuery],
  };
}

export function useResumenDocsDetalle(
  embarque: EmbarqueRow, estadoVisual: string, documentos: DocumentoEmbarqueRow[],
) {
  const siguienteEstado = getSiguienteEstado(estadoVisual);
  const embarqueId = embarque.id;
  const { faltantes: docsFaltantes, sinVerificar } = useDocsFaltantesParaEstado(embarqueId, siguienteEstado);
  const { data: cierreCheck } = useValidacionCierre(embarqueId);
  const verificacionCierrePendiente = siguienteEstado === "Cerrado" ? sinVerificar : undefined;
  const pendientes = {
    documentos: sinVerificar ? undefined : docsFaltantes.length,
    cierre: cierreCheck && !cierreCheck.cerrado && !verificacionCierrePendiente
      ? sincronizarCheckDocumentosCierre(cierreCheck.checks ?? [], docsFaltantes).filter((c) => !c.ok).length : undefined,
  };
  const avisoDocumentos = siguienteEstado === getSiguienteEstado(embarque.estado) ? undefined : sinVerificar;
  const docsRequeridos = sinVerificar ? undefined : documentos.filter((d) => d.estado !== "No aplica").length;
  return { docsFaltantes, docsRequeridos, sinVerificar, siguienteEstado, avisoDocumentos, verificacionCierrePendiente, pendientes };
}
