import { Document, Page, Text, View } from "@react-pdf/renderer";
import type { CotizacionRow } from "@/features/cotizacion/types";
import type { TipoContenedorCatalogo } from "@/lib/domain/tipoContenedor";
import { TASA_IVA } from "@/lib/financial/financialUtils";
import { tasasEfectivas } from "@/lib/financial/etiquetaTasaIva";
import { formatDate, formatFechaDia } from "@/lib/formatters";
import { calcularTotales, splitConceptos } from "@/generators/cotizacion/conceptosTables";
import { fiscalCotizacionParaDocumento } from "@/features/cotizacion/domain/snapshotFiscalCotizacion";
import { styles } from "../theme/styles";
import { NotasSection } from "../components/NotasSection";
import { Footer } from "../components/Footer";
import { DataTable } from "../components/DataTable";
import { TotalesBox } from "../components/TotalesBox";
import { BrandHeader, type EmisorInfo } from "../components/BrandHeader";
import { BillToBlock } from "../components/BillToBlock";
import { columnasUSD, columnasMXN, subnotaCliente, armarBloques } from "./cotizacionColumnas";
import {
  SeccionDatosYMercancia,
  SeccionProspecto,
  SeccionResumenRuta,
} from "./cotizacionSections";

import { traductorCotizacion, type IdiomaCotizacionPdf } from "./cotizacionIdioma";

interface Props {
  idioma?: IdiomaCotizacionPdf;
  cotizacion: CotizacionRow;
  /** Aéreo: escalas de la tarifa ligada (null = directo, undefined = sin dato). */
  escalas?: string[] | null;
  tasaIva?: number;
  emisor?: EmisorInfo;
  tiposContenedor?: ReadonlyArray<TipoContenedorCatalogo>;
  /** Inicio de una tarifa que aún no está vigente (null = ya vigente). */
  inicioTarifa?: string | null;
}

function documentAuthor(emisor?: EmisorInfo) {
  return emisor?.organizacionNombre || emisor?.razonSocial || "Empresa";
}

function ResumenFiscalPdf({ cotizacion, tasaIva, idioma }: { cotizacion: CotizacionRow; tasaIva: number; idioma: IdiomaCotizacionPdf }) {
  const t = traductorCotizacion(idioma);
  const fiscal = fiscalCotizacionParaDocumento(cotizacion);
  const conFiscal = fiscal.estado === "confirmado" || fiscal.estado === "pendiente";
  const totales = calcularTotales(cotizacion.conceptos_venta, tasaIva);
  const { usd, mxn } = splitConceptos(cotizacion.conceptos_venta);
  const hayIva = totales.ivaUSD > 0 || totales.ivaMXN > 0;
  const bloques = conFiscal ? fiscal.bloques.map((b) => ({ ...b, retIsr: b.ret_isr, retIva: b.ret_iva, provisional: fiscal.estado === "pendiente" }))
    : armarBloques(usd, mxn, totales, tasaIva);
  const notaFiscal = fiscal.estado === "pendiente"
    ? "Importes provisionales. La evaluación fiscal debe resolverse antes de enviar o aceptar esta cotización."
    : "Los impuestos se agrupan por tasa en el total del documento. Las columnas Base + IVA no descuentan retenciones.";
  return <TotalesBox bloques={bloques}
    traducir={t} nota={conFiscal ? t(notaFiscal) : hayIva ? t("* El IVA se aplica según el tratamiento fiscal de cada concepto.") : undefined} />;

}

function filasAlmacenaje(c: CotizacionRow, t: (texto: string) => string) {
  if (!c.almacenaje_tarifa_id) return [];
  return [
    ...(c.almacenaje_fecha_ingreso ? [{ label: t("Ingreso al almacén"), value: formatDate(c.almacenaje_fecha_ingreso) }] : []),
    ...(c.almacenaje_fecha_salida ? [{ label: t("Salida estimada del almacén"), value: formatDate(c.almacenaje_fecha_salida) }] : []),
    ...(c.almacenaje_cantidad ? [{ label: t("Unidades en almacenaje"), value: String(c.almacenaje_cantidad) }] : []),
  ];
}

function datosEncabezado(cotizacion: CotizacionRow, t: (texto: string) => string, inicioTarifa?: string | null) {
  return [
    { label: t("Estado"), value: t(cotizacion.estado) },
    // W-12 (QA r2): `created_at.substring(0,10)` tomaba el día UTC (de 18:00 a
    // 23:59 CDMX ya es "mañana"). `formatFechaDia` formatea en la TZ de negocio.
    { label: t("Fecha"), value: formatFechaDia(cotizacion.created_at) },
    ...(cotizacion.fecha_vigencia
      ? [{ label: t("Vigencia"), value: formatDate(cotizacion.fecha_vigencia) }]
      : []),
    ...(inicioTarifa ? [{ label: t("Tarifa válida desde"), value: formatDate(inicioTarifa) }] : []),
    ...(cotizacion.fecha_estimada_operacion
      ? [{ label: t("Operación estimada"), value: formatDate(cotizacion.fecha_estimada_operacion) }]
      : []),
    ...filasAlmacenaje(cotizacion, t),
  ];
}

export function CotizacionDocument({ cotizacion, tasaIva = TASA_IVA, emisor, tiposContenedor = [], escalas, inicioTarifa, idioma = "es" }: Props) {
  const t = traductorCotizacion(idioma);
  const fiscal = fiscalCotizacionParaDocumento(cotizacion);
  const conFiscal = fiscal.estado === "confirmado" || fiscal.estado === "pendiente";
  const totales = calcularTotales(cotizacion.conceptos_venta, tasaIva);
  const { usd, mxn } = splitConceptos(cotizacion.conceptos_venta);
  const hayIvaUsd = tasasEfectivas(usd, tasaIva).length > 0 || totales.ivaUSD > 0;
  const hayIvaMxn = tasasEfectivas(mxn, tasaIva).length > 0 || totales.ivaMXN > 0;
  const nombre = cotizacion.es_prospecto
    ? `${cotizacion.prospecto_empresa} (${t("Prospecto")})`
    : cotizacion.cliente_nombre;

  const resumenTotales = <ResumenFiscalPdf cotizacion={cotizacion} tasaIva={tasaIva} idioma={idioma} />;

  return (
    <Document title={`${cotizacion.folio} - ${t("Cotización")}`} author={documentAuthor(emisor)}>
      <Page size="LETTER" style={styles.page}>
        <BrandHeader
          tipoDocumento={t("Cotización")}
          traducir={t}
          folio={cotizacion.folio}
          emisor={emisor}
          meta={datosEncabezado(cotizacion, t, inicioTarifa)}
        />
        <BillToBlock
          titulo={t(cotizacion.es_prospecto ? "Destinatario (Prospecto)" : "Destinatario")}
          destinatario={{ nombre }}
        />
        <SeccionResumenRuta c={cotizacion} idioma={idioma} />
        <SeccionProspecto c={cotizacion} idioma={idioma} />
        <SeccionDatosYMercancia c={cotizacion} idioma={idioma} tiposContenedor={tiposContenedor} escalas={escalas} />

        {/* v13.823.77: el título arrastra al menos el encabezado de la tabla. */}
        <View wrap={false} minPresenceAhead={90}>
          <Text style={[styles.h3, { marginTop: 10 }]}>{t("Conceptos de Venta")}</Text>
        </View>

        {usd.length > 0 ? (
          <>
            <Text style={styles.h4} minPresenceAhead={70}>{t("Conceptos en USD")}</Text>
            <DataTable
              columns={columnasUSD(tasaIva, hayIvaUsd, conFiscal, idioma)}
              rows={usd}
              renderSubrow={subnotaCliente}
              afterLastRow={mxn.length === 0 ? resumenTotales : undefined}
            />
          </>
        ) : null}

        {mxn.length > 0 ? (
          <>
            <Text style={styles.h4} minPresenceAhead={70}>
              {t("Conceptos en MXN")}{hayIvaMxn ? ` + ${t("IVA")}` : ""}
            </Text>
            <DataTable
              columns={columnasMXN(tasaIva, hayIvaMxn, conFiscal, idioma)}
              rows={mxn}
              renderSubrow={subnotaCliente}
              afterLastRow={resumenTotales}
            />
          </>
        ) : null}

        {cotizacion.conceptos_venta.length === 0 ? <Text style={styles.emptyState}>{t("Sin conceptos para mostrar.")}</Text> : null}
        {cotizacion.conceptos_venta.length === 0 ? resumenTotales : null}

        <NotasSection notas={cotizacion.notas} titulo={t("Notas")} />

        <Footer traducir={t} emisor={emisor} empresaNombre={emisor?.razonSocial} />
      </Page>
    </Document>
  );
}
