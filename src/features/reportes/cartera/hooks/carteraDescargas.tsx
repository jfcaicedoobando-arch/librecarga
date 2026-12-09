/**
 * Descargas del reporte de Cartera y Antigüedad (CSV y PDF).
 * Aísla los efectos de descarga fuera de la pantalla para respetar el
 * límite de tamaño de componentes.
 */
import { todayLocalISO } from "@/lib/date/today";
import { descargarBlob } from "@/lib/downloadBlob";
import { prepararDocumentoCartera, proyectarBloquesCartera, type BloqueCartera } from "../services/carteraDocumento";
export type { BloqueCartera } from "../services/carteraDocumento";
import { assertCarteraScopeCurrent, type CarteraDataScope } from "../services/carteraSnapshot";
import { notifyError, notifySuccess, notifyWarning } from "@/lib/ui/appFeedback";
import { carteraACsv, nombreArchivoCartera } from "../services/carteraExport";

function assertCorteActual(fechaCorte: string, revisionCorte?: number): void {
  if (!revisionCorte && fechaCorte !== todayLocalISO()) {
    throw new Error("Cambió el día del reporte. Espera a que se actualice la cartera y vuelve a exportar.");
  }
}

function nombreCorte(fecha: string, extension: "pdf" | "csv", filtrado: boolean, revision?: number) {
  const nombre = nombreArchivoCartera(fecha, extension, filtrado);
  return revision ? nombre.replace(`.${extension}`, `-r${revision}.${extension}`) : nombre;
}

export function descargarCarteraCsv(fechaCorte: string, bloques: readonly BloqueCartera[], dataScope: CarteraDataScope, busqueda = "", revisionCorte?: number): void {
  const proyeccion = proyectarBloquesCartera(bloques);
  const detalle = proyeccion.flatMap((b) => b.facturas);
  if (detalle.length === 0) {
    notifyWarning(undefined, {
      title: "Sin datos para exportar",
      description: "No hay facturas con saldo en la fecha de corte seleccionada.",
    });
    return;
  }
  try {
    assertCarteraScopeCurrent(dataScope);
    assertCorteActual(fechaCorte, revisionCorte);
    const csv = carteraACsv(
      detalle,
      proyeccion.map((b) => ({ bloque: b.titulo, filas: b.totales })),
    );
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    descargarBlob(blob, nombreCorte(fechaCorte, "csv", !!busqueda.trim(), revisionCorte));
    notifySuccess(undefined, {
      title: "Cartera descargada en CSV",
      description: `${detalle.length} fila(s) de detalle`,
    });
  } catch (error) {
    notifyError(undefined, {
      title: "No se pudo generar el CSV",
      error,
      method: "CARTERA_AGING_CSV",
    });
  }
}

export async function descargarCarteraPdf(
  fechaCorte: string,
  leyendaTc: string,
  bloques: readonly BloqueCartera[],
  dataScope: CarteraDataScope,
  opciones: { busqueda?: string; sigueVigente?: () => boolean; signal?: AbortSignal; revisionCorte?: number } = {},
): Promise<void> {
  const { busqueda = "", sigueVigente = () => true, signal, revisionCorte } = opciones;
  // El loader de identidad y toBlob no aceptan señales: se descartan sus
  // continuaciones, sin afirmar que se interrumpe el trabajo ya iniciado.
  const cancelado = () => signal?.aborted || !sigueVigente();
  try {
    if (cancelado()) return;
    assertCarteraScopeCurrent(dataScope);
    assertCorteActual(fechaCorte, revisionCorte);
    const [{ pdf }, { ReporteCarteraDocument }, documento] = await Promise.all([
      import("@react-pdf/renderer"),
      import("@/pdf/documents/ReporteCarteraDocument"),
      prepararDocumentoCartera({ organizationId: dataScope.organizationId, fechaCorte, leyendaTc, busqueda, bloques }),
    ]);
    if (cancelado()) return;
    assertCarteraScopeCurrent(dataScope);
    assertCorteActual(fechaCorte, revisionCorte);
    const blob = await pdf(<ReporteCarteraDocument {...documento} />).toBlob();
    if (cancelado()) return;
    assertCarteraScopeCurrent(dataScope);
    assertCorteActual(fechaCorte, revisionCorte);
    descargarBlob(blob, nombreCorte(fechaCorte, "pdf", !!busqueda.trim(), revisionCorte));
    notifySuccess(undefined, { title: "Cartera descargada en PDF" });
  } catch (error) {
    if (cancelado()) return;
    notifyError(undefined, {
      title: "No se pudo generar el PDF",
      error,
      method: "CARTERA_AGING_PDF",
    });
  }
}
