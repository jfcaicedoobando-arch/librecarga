import type { AuthContext } from "../_shared/auth.ts";
import type { interpretarRespuesta } from "./extraccion.ts";
import { obtenerTextoEstadoPdf } from "./textoEstadoPdf.ts";
import { compararTextoPdf, referenciaBbva, type EvidenciaTextoPdf } from "./cotejoTextoPdf.ts";

type Lectura = NonNullable<ReturnType<typeof interpretarRespuesta>>;

function conceptosBbva(pdf: EvidenciaTextoPdf, lectura: Lectura, conceptos: string[]) {
  if (pdf.formato !== "bbva" || pdf.campos.length !== 9 || pdf.ambiguos || pdf.sinTexto.length ||
      !conceptos.length || conceptos.length !== lectura.lines.length || conceptos.some(c => !c)) return lectura;
  // Completar el borrador con texto literal sólo cuando todos los datos financieros, referencias y posiciones ya coinciden.
  const lineas = lectura.lines.map((linea, i) => ({
    ...linea, reference: referenciaBbva(linea.reference), description: conceptos[i],
    settlementDate: pdf.movimientos[i].fechaLiquidacion,
  }));
  const propuesta = { ...lectura, lines: lineas };
  const cotejo = compararTextoPdf(pdf, propuesta);
  return cotejo.comparados === 9 && !cotejo.diferencias.length && cotejo.coincidencias === lineas.length
    ? propuesta : lectura;
}

async function cotejoOriginal(bytes: ArrayBuffer, lectura: Lectura, completarBbva: boolean) {
  try {
    const originales: string[] = [];
    // Contrastar las descripciones en memoria únicamente. El PDF puede contener datos personales.
    const pdf = await obtenerTextoEstadoPdf(bytes, (texto, indice) => { originales[indice] = texto; });
    const propuesta = completarBbva ? conceptosBbva(pdf, lectura, originales) : lectura;
    const normalizar = (texto: string) => texto.trim().toUpperCase().replace(/\s+/g, " ");
    const ausentes = originales.filter(o => !o).length;
    const conceptos = originales.filter((o, i) => o && normalizar(o) !== normalizar(propuesta.lines[i]?.description ?? "")).length;
    const resultado = compararTextoPdf(pdf, propuesta);
    const comparables = resultado.coincidencias === propuesta.lines.length && !resultado.diferencias.length;
    const informe = {
      campos: resultado.comparados,
      coinciden: resultado.coincidencias,
      impresas: pdf.movimientos.length,
      diferencias: resultado.diferencias.length + (comparables ? conceptos : 0),
      conceptos: comparables ? conceptos : 0,
      pendientes: resultado.pendientes,
      ambiguos: pdf.ambiguos + ausentes,
      sinTexto: pdf.sinTexto.length,
      sinMovimientos: !!pdf.sinMovimientos.length,
    };
    return { lectura: propuesta, informe };
  } catch {
    // El formato no permitió reconocer el texto. Nunca confundirlo con un PDF sin actividad.
    return { lectura, informe: { campos: 0, coinciden: 0, impresas: 0, diferencias: 0, pendientes: lectura.lines.length,
      ambiguos: 0, sinTexto: lectura.pages, sinMovimientos: false } };
  }
}

export async function informeOriginal(bytes: ArrayBuffer, lectura: Lectura) {
  return (await cotejoOriginal(bytes, lectura, false)).informe;
}

export async function sellarLectura(
  auth: AuthContext, ids: { org: string; cuenta: string; id: string }, original: string, lectura: Lectura, reportado: boolean,
) {
  try {
    const bytes = Uint8Array.from(atob(original), (c) => c.charCodeAt(0)).buffer;
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const soporte = "sha256:" + Array.from(digest, (v) => v.toString(16).padStart(2, "0")).join("");
    const cotejo = await cotejoOriginal(bytes, lectura, true);
    const { data, error } = await auth.adminClient.rpc("banco_pdf_sellar", {
      p_cuenta: ids.cuenta, p_id: ids.id, p_actor: auth.userId, p_empresa: ids.org,
      p_soporte: soporte, p_lectura: cotejo.lectura, p_informe: cotejo.informe, p_modelo: reportado,
    });
    if (error || data?.lectura?.status !== "review" || !["model_reported", "model_unreported"].includes(data.modelReport)) return null;
    return { lectura: data.lectura, modelReport: data.modelReport };
  } catch {
    return null;
  }
}
