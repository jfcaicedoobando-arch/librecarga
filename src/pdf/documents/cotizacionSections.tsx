import { resumenDimensionesAereas } from "@/features/cotizacion/domain/medidasAereas";
import { View, Text } from "@react-pdf/renderer";
import { styles } from "../theme/styles";
import type { CotizacionRow, DimensionLCL, DimensionAerea } from "@/features/cotizacion/types";
import { buildDatosGenerales, buildMercancia } from "@/generators/cotizacion/datosGenerales";
import type { TipoContenedorCatalogo } from "@/lib/domain/tipoContenedor";
import { KeyValueGrid } from "../components/KeyValueGrid";
import { DataTable, type PdfColumn } from "../components/DataTable";
import { sanitizePdfText } from "../text/sanitizePdfText";
import { itemsBanderasAereas } from "@/features/cotizacion/domain/banderasAereas";
import { itemEscalas } from "@/features/cotizacion/domain/escalasVuelo";
import { esIncotermSinFleteVenta, esIncotermConSeguroIncluido } from "@/features/cotizacion/utils/incotermRules";

import { traductorCotizacion, traducirDatosCotizacion, type IdiomaCotizacionPdf } from "./cotizacionIdioma";

interface Props {
  idioma?: IdiomaCotizacionPdf;
  c: CotizacionRow;
}

interface PropsConCatalogo extends Props {
  tiposContenedor?: ReadonlyArray<TipoContenedorCatalogo>;
}

/** Sección "Datos del Prospecto" sólo cuando aplica. */
function SeccionProspecto({ c, idioma = "es" }: Props) {
  const t = traductorCotizacion(idioma);
  if (!c.es_prospecto) return null;
  const items: Array<[string, string]> = [
    [t("Empresa"), c.prospecto_empresa || "-"],
    [t("Contacto"), c.prospecto_contacto || "-"],
    ["Email", c.prospecto_email || "-"],
    [t("Teléfono"), c.prospecto_telefono || "-"],
  ];
  return (
    <View wrap={false}>
      <Text style={styles.h3}>{t("Datos del Prospecto")}</Text>
      <KeyValueGrid items={items} columns={4} />
    </View>
  );
}

/** Resumen ejecutivo de la ruta para lectura rápida del cliente. */
export function SeccionResumenRuta({ c, idioma = "es" }: Props) {
  const t = traductorCotizacion(idioma);
  const partes: string[] = [];
  if (c.origen || c.destino) partes.push(`${c.origen || '—'}  \u2192  ${c.destino || '—'}`);
  if (c.modo) partes.push(t(c.modo));
  if (c.incoterm) partes.push(c.incoterm);
  if (c.tiempo_transito_dias != null) partes.push(`${t("Tránsito")} ${c.tiempo_transito_dias} ${t("días")}`);
  const sinFleteVenta = esIncotermSinFleteVenta(c.incoterm, c.modo);
  if (partes.length === 0 && !sinFleteVenta) return null;
  return (
    <View style={{ marginTop: 4, marginBottom: 4 }} wrap={false}>
      <Text style={{ ...styles.paragraph, fontSize: 10 }}>{sanitizePdfText(partes.join("  ·  "))}</Text>
      {sinFleteVenta && (
        <Text style={{ ...styles.paragraph, fontSize: 9, fontStyle: "italic", marginTop: 2 }}>
          {idioma === "en"
            ? `Terms ${c.incoterm} (Incoterms® 2020): the seller at origin covers freight${esIncotermConSeguroIncluido(c.incoterm) ? " and insurance" : ""} to the destination. Quoted charges cover only local services at destination.`
            : `Términos ${c.incoterm} (Incoterms® 2020): el vendedor en origen cubre el flete${esIncotermConSeguroIncluido(c.incoterm) ? " y el seguro" : ""} hasta el lugar de destino. Los conceptos cotizados corresponden únicamente a servicios locales en destino.`}
        </Text>
      )}
    </View>
  );
}

/** Tabla de dimensiones (LCL marítimo o aéreo). */
export function SeccionDimensiones({ c, idioma = "es" }: Props) {
  const t = traductorCotizacion(idioma);
  const esLcl = c.modo === "Marítimo" && c.tipo_embarque === "LCL";
  const esAereo = c.modo === "Aéreo";
  if (esLcl) {
    const lcl: DimensionLCL[] = Array.isArray(c.dimensiones_lcl) ? c.dimensiones_lcl : [];
    if (lcl.length === 0) return null;
    const cols: PdfColumn<DimensionLCL>[] = [
      { key: "piezas", title: t("Piezas"), cellStyle: styles.cellQty, render: (r) => String(r.piezas) },
      { key: "alto_cm", title: t("Alto (cm)"), cellStyle: styles.cellNum, render: (r) => String(r.alto_cm) },
      { key: "largo_cm", title: t("Largo (cm)"), cellStyle: styles.cellNum, render: (r) => String(r.largo_cm) },
      { key: "ancho_cm", title: t("Ancho (cm)"), cellStyle: styles.cellNum, render: (r) => String(r.ancho_cm) },
      { key: "volumen_m3", title: t("Volumen m³"), cellStyle: styles.cellNum, render: (r) => r.volumen_m3.toFixed(4) },
    ];
    return (
      <>
        <Text style={styles.h4}>{t("Dimensiones")}</Text>
        <DataTable columns={cols} rows={lcl} />
        <Text style={{ ...styles.paragraph, textAlign: "right", fontSize: 9 }}>
          {t("Total piezas")}: {c.piezas}   ·   {t("Volumen total")}: {c.volumen_m3} m³
        </Text>
      </>
    );
  }
  if (esAereo) {
    const a: DimensionAerea[] = Array.isArray(c.dimensiones_aereas) ? c.dimensiones_aereas : [];
    if (a.length === 0) return null;
    const medidas = resumenDimensionesAereas(a);
    const cols: PdfColumn<DimensionAerea>[] = [
      { key: "piezas", title: t("Piezas"), cellStyle: styles.cellQty, render: (r) => String(r.piezas) },
      { key: "alto_cm", title: t("Alto (cm)"), cellStyle: styles.cellNum, render: (r) => String(r.alto_cm) },
      { key: "largo_cm", title: t("Largo (cm)"), cellStyle: styles.cellNum, render: (r) => String(r.largo_cm) },
      { key: "ancho_cm", title: t("Ancho (cm)"), cellStyle: styles.cellNum, render: (r) => String(r.ancho_cm) },
      { key: "peso_volumetrico_kg", title: t("Peso vol. (kg)"), cellStyle: styles.cellNum, render: (r) => r.peso_volumetrico_kg.toFixed(2) },
    ];
    return (
      <>
        <Text style={styles.h4}>{t("Dimensiones")}</Text>
        <DataTable columns={cols} rows={a} />
        <Text style={{ ...styles.paragraph, textAlign: "right", fontSize: 9 }}>
          {t("Total piezas")}: {c.piezas}   ·   {t("Peso volumétrico total")}: {medidas.pesoVolumetricoKg.toFixed(2)} kg   ·   {t("Volumen total")}: {medidas.volumenM3.toFixed(2)} m³
        </Text>
      </>
    );
  }
  return null;
}

export { SeccionProspecto };

/** Sección Datos Generales + Mercancía + descripciones propias + dimensiones. */
export function SeccionDatosYMercancia({ c, tiposContenedor = [], escalas, idioma = "es" }: PropsConCatalogo & { escalas?: string[] | null }) {
  const t = traductorCotizacion(idioma);
  const aereas = c.modo === "Aéreo" ? [...itemEscalas(escalas), ...itemsBanderasAereas(c)] : [];
  return (
    <>
      <View wrap={false}>
        <Text style={[styles.h3, { marginTop: 10 }]}>{t("Datos Generales")}</Text>
        <KeyValueGrid items={traducirDatosCotizacion(buildDatosGenerales(c), idioma)} columns={3} />
      </View>
      <View wrap={false}>
        <Text style={[styles.h3, { marginTop: 10 }]}>{t("Mercancía")}</Text>
        <KeyValueGrid items={traducirDatosCotizacion(buildMercancia(c, tiposContenedor), idioma)} columns={3} />
      </View>
      {aereas.length > 0 && (
        <View wrap={false}>
          <Text style={[styles.h3, { marginTop: 10 }]}>{t("Condiciones de transporte aéreo")}</Text>
          <KeyValueGrid items={traducirDatosCotizacion(aereas, idioma)} columns={3} />
        </View>
      )}
      {c.descripcion_mercancia?.trim() ? (
        <>
          <Text style={{ ...styles.label, marginTop: 6 }} minPresenceAhead={24}>{t("Descripción de la mercancía")}</Text>
          {c.descripcion_mercancia.split(/\r?\n\r?\n/).map((parrafo, i) => (
            <Text key={i} style={{ ...styles.paragraph, fontSize: 9 }} wrap>{parrafo}</Text>
          ))}
        </>
      ) : null}
      {c.descripcion_adicional ? (
        <View style={{ marginTop: 6 }} wrap>
          <Text style={styles.label}>{t("Descripción Adicional")}</Text>
          <Text style={{ ...styles.paragraph, fontSize: 9 }} wrap>{c.descripcion_adicional}</Text>
        </View>
      ) : null}
      <SeccionDimensiones c={c} idioma={idioma} />
    </>
  );
}
