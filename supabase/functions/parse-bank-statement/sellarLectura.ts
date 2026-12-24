import type { AuthContext } from "../_shared/auth.ts";
import type { interpretarRespuesta } from "./extraccion.ts";
import { obtenerTextoEstadoPdf } from "./textoEstadoPdf.ts";
import { compararTextoPdf } from "./cotejoTextoPdf.ts";

type Lectura = NonNullable<ReturnType<typeof interpretarRespuesta>>;

export async function informeOriginal(bytes: ArrayBuffer, lectura: Lectura) {
  try {
    let conceptos = 0, ausentes = 0;
    // Contrastar las descripciones en memoria únicamente. El PDF puede contener datos personales.
    const pdf = await obtenerTextoEstadoPdf(bytes, (texto, indice) => {
      if (!texto) ausentes++;
      else if (texto !== lectura.lines[indice]?.description.trim().toUpperCase().replace(/\s+/g, " ")) conceptos++;
    });
    const resultado = compararTextoPdf(pdf, lectura);
    const comparables = resultado.coincidencias === lectura.lines.length && !resultado.diferencias.length;
    return {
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
  } catch {
    // El formato no permitió reconocer el texto. Nunca confundirlo con un PDF sin actividad.
    return { campos: 0, coinciden: 0, impresas: 0, diferencias: 0, pendientes: lectura.lines.length,
      ambiguos: 0, sinTexto: lectura.pages, sinMovimientos: false };
  }
}

export async function sellarLectura(
  auth: AuthContext, ids: { org: string; cuenta: string; id: string }, original: string, lectura: Lectura, reportado: boolean,
) {
  try {
    const bytes = Uint8Array.from(atob(original), (c) => c.charCodeAt(0)).buffer;
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const soporte = "sha256:" + Array.from(digest, (v) => v.toString(16).padStart(2, "0")).join("");
    const { data, error } = await auth.adminClient.rpc("banco_pdf_sellar", {
      p_cuenta: ids.cuenta, p_id: ids.id, p_actor: auth.userId, p_empresa: ids.org,
      p_soporte: soporte, p_lectura: lectura, p_informe: await informeOriginal(bytes, lectura), p_modelo: reportado,
    });
    if (error || data?.lectura?.status !== "review" || !["model_reported", "model_unreported"].includes(data.modelReport)) return null;
    return { lectura: data.lectura, modelReport: data.modelReport };
  } catch {
    return null;
  }
}
