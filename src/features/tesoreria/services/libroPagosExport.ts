/**
 * Exportación (lógica pura) del libro maestro de pagos a CSV y PDF.
 */
import { estadoPagoVisible, filtroRegistro } from "@/features/tesoreria/domain/conciliacionPago";
import { formatCurrency, formatDate, toTitleCase } from "@/lib/formatters";
import { toCsv } from "@/lib/csv/serializeCsv";
import {
  etiquetaTipoPagoLibro, tratamientoLibro, desgloseLibroPagos, estadoRepCanonico,
  FILTROS_LIBRO_PAGOS_INICIALES,
  VISTA_LABELS,
  type FiltrosLibroPagos,
  type PagoLibro,
  type TotalesLibroPagos,
} from "@/features/tesoreria/domain/libroPagos";
import { etiquetaMetodoPago } from "@/features/tesoreria/domain/metodoPago";

export interface FilaLibroPagosExport {
  fecha: string;
  tipo: string;
  contraparte: string;
  documento: string;
  metodo: string;
  referencia: string;
  cuenta: string;
  monto: string;
  tipoCambio: string;
  fuenteTc: string;
  montoMxn: string;
  estado: string;
  tratamiento: string;
  rep: string;
  grupo: string;
}

export const ENCABEZADOS_LIBRO_PAGOS = [
  "Fecha",
  "Tipo",
  "Contraparte",
  "Documento",
  "Método",
  "Referencia",
  "Cuenta",
  "Monto",
  "Tipo de cambio",
  "Fuente del TC",
  "Equivalente MXN",
  "Conciliación",
  "Vigencia", "REP", "Origen del cobro",
] as const;

function esMxn(moneda: string): boolean {
  return (moneda || "MXN").toUpperCase() === "MXN";
}

/**
 * Fuente del tipo de cambio del pago. Se conserva el TC con el que tesorería
 * registró el pago (así el reporte cuadra con lo asentado y con el banco).
 */
export function fuenteTcPago(p: Pick<PagoLibro, "moneda" | "tipo_cambio">): string {
  if (esMxn(p.moneda)) return "Moneda nacional";
  // MNY-P2.3: un pago legacy sin T/C se reporta como desconocido, no como 1.
  return p.tipo_cambio && p.tipo_cambio > 0
    ? "TC registrado del pago"
    : "Sin TC registrado";
}

export function filasLibroPagosExport(
  pagos: readonly PagoLibro[],
): FilaLibroPagosExport[] {
  return pagos.map((p) => ({
    fecha: formatDate(p.fecha),
    tipo: etiquetaTipoPagoLibro(p),
    contraparte: p.contraparte ?? "—",
    documento: p.documento_folio ?? "—",
    metodo: p.metodo_pago ?? "—",
    referencia: p.referencia ?? "—",
    cuenta: p.cuenta_alias ?? "—",
    monto: formatCurrency(p.monto, p.moneda),
    tipoCambio: esMxn(p.moneda)
      ? "1.0000"
      : p.tipo_cambio && p.tipo_cambio > 0
        ? p.tipo_cambio.toFixed(4)
        : "Sin T/C",
    fuenteTc: p.tipo === "devolucion_anticipo" && !esMxn(p.moneda) && p.tipo_cambio
      ? "TC registrado del anticipo original" : fuenteTcPago(p),
    montoMxn: p.monto_mxn == null ? "Sin T/C" : formatCurrency(p.monto_mxn, "MXN"),
    estado: estadoPagoVisible(p),
    tratamiento: tratamientoLibro(p),
    rep: p.tipo === "cobro" ? [p.folio_rep, estadoRepCanonico(p.estado_rep)].filter(Boolean).join(" · ") : "",
    grupo: p.tipo === "cobro" ? (p.lote_id ? "Lote" : "Individual") : "",
  }));
}

export function libroPagosACsv(filas: readonly FilaLibroPagosExport[]): string {
  return toCsv(
    [...ENCABEZADOS_LIBRO_PAGOS],
    filas.map((f) => [
      f.fecha, f.tipo, f.contraparte, f.documento, f.metodo,
      f.referencia, f.cuenta, f.monto, f.tipoCambio, f.fuenteTc, f.montoMxn, f.estado, f.tratamiento, f.rep, f.grupo,
    ]),
  );
}

export function resumenOrigen(pagos: readonly PagoLibro[]) {
  const { vigentes, historicos, excluidos, origen } = desgloseLibroPagos(pagos);
  const conteo = [vigentes + (vigentes === 1 ? " vigente" : " vigentes"),
    historicos + (historicos === 1 ? " histórico" : " históricos"),
    excluidos ? excluidos + " sin flujo" : null].filter(Boolean).join(" · ");
  const totales = origen.map(g => {
    const monto = (n: number) => formatCurrency(n, g.moneda);
    const detalle = g.aplicaciones > 0
      ? ` (${g.aplicaciones} en lote por ${monto(g.lote)} y ${g.sueltos} individuales por ${monto(g.individuales)})` : "";
    return [
      g.cobrado ? "Cobrado " + monto(g.cobrado) + detalle : null,
      g.pagado ? "Pagado " + monto(g.pagado) : null,
      g.devuelto ? "Devuelto " + monto(g.devuelto) : null,
    ].filter(Boolean).join(" · ");
  });
  return { conteo, totales: totales.filter(Boolean) };
}

/** Contexto del PDF, en los mismos términos que los filtros de la vista. */
export function describirFiltrosLibroPagos(filtros: FiltrosLibroPagos, cuenta?: string): string[] {
  const porDefecto = FILTROS_LIBRO_PAGOS_INICIALES;
  const vista = VISTA_LABELS[filtros.vista];
  const texto = filtros.texto.trim().replace(/\s+/g, " ");
  return [
    vista && filtros.vista !== porDefecto.vista && `Vista: ${vista}`,
    filtros.cuentaId !== porDefecto.cuentaId && `Cuenta bancaria: ${cuenta ?? "seleccionada"}`,
    filtros.moneda !== porDefecto.moneda && `Moneda: ${filtros.moneda}`,
    filtros.metodo !== porDefecto.metodo && `Medio de pago: ${etiquetaMetodoPago(filtros.metodo)}`,
    filtros.conciliacion !== porDefecto.conciliacion && `Conciliación: ${toTitleCase(filtroRegistro(filtros.conciliacion))}`,
    filtros.rep !== porDefecto.rep && `Complemento: ${toTitleCase(filtros.rep)}`,
    texto && `Búsqueda: ${texto.length > 120 ? `${texto.slice(0, 120)}…` : texto}`,
  ].filter((valor): valor is string => Boolean(valor));
}

/** Resumen del periodo, ya formateado, para encabezar el CSV/PDF. */
export function resumenLibroPagos(
  desde: string,
  hasta: string,
  totales: TotalesLibroPagos,
): { periodo: string; cobrado: string; pagado: string; devuelto: string; neto: string; conteo: string } {
  return {
    periodo: `${formatDate(desde)} – ${formatDate(hasta)}`,
    cobrado: formatCurrency(totales.cobradoMxn, "MXN"),
    pagado: formatCurrency(totales.pagadoMxn, "MXN"),
    devuelto: formatCurrency(totales.devueltoMxn, "MXN"),
    neto: formatCurrency(totales.netoMxn, "MXN"),
    conteo: String(totales.conteo),
  };
}

/** Nombre de archivo: `pagos-<desde>-<hasta>.<ext>`. */
export function nombreArchivoLibroPagos(
  desde: string,
  hasta: string,
  ext: "csv" | "pdf",
): string {
  return `pagos-${desde}-${hasta}.${ext}`;
}
