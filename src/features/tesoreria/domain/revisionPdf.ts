import type { LecturaPdf } from "./estadoPdf";
import { z } from "zod";

export const evaluacionPdf = z.object({
  estado: z.uuid(), anterior: z.number().int().positive(), soporte: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  firma: z.string().regex(/^[0-9a-f]{64}$/), lectura: z.string().regex(/^[0-9a-f]{64}$/),
  inicial: z.string().regex(/^[0-9a-f]{64}$/).nullable(), cambio: z.boolean().nullable(),
  modeloReportado: z.boolean().nullable(),
  resultado: z.enum(["sin_fuente", "diferencias", "sin_texto", "parcial", "correccion", "coincidencia"]),
  texto: z.object({
    diferencias: z.number().int().nonnegative(), coinciden: z.number().int().nonnegative(),
    pendientes: z.number().int().nonnegative(), impresas: z.number().int().nonnegative(),
    conceptos: z.number().int().nonnegative().optional(),
  }).nullable(),
});
export type EvaluacionPdf = z.infer<typeof evaluacionPdf>;
export type DecisionPdf = { firma: string; confirmo: true; acepto?: true; motivo?: string };
export const historialPdf = z.array(z.object({
  version: z.number().int().positive(), autor: z.uuid(), fecha: z.string(), evaluacion: evaluacionPdf,
  confirmada: z.boolean(), excepcion: z.boolean(), motivo: z.string().nullable(),
}));

const mensajes = {
  sin_fuente: "No hay una lectura automática verificada del original. Revisa todas las páginas.",
  diferencias: "La lectura automática inicial tenía diferencias con el texto del original.",
  sin_texto: "No se pudo comparar el texto del PDF. Verifica los saldos y cada movimiento en el original antes de confirmar.",
  parcial: "La comprobación automática del original fue parcial.",
  correccion: "La captura difiere de la primera lectura automática.",
  coincidencia: "La captura coincide con la lectura inicial en los campos comprobados.",
};

export function describirCotejo(e: EvaluacionPdf) {
  const cambio = e.cambio && e.resultado !== "correccion" ? " La captura cambió después de la lectura inicial." : "";
  const detalle = e.texto?.diferencias ? " Diferencias iniciales con el PDF · " + e.texto.diferencias + "." : "";
  const concepto = e.texto?.conceptos ? " Revisa las descripciones de los movimientos." : "";
  const modelo = e.modeloReportado === false ? " Falta la identificación del modelo usado." : "";
  return mensajes[e.resultado] + cambio + detalle + concepto + modelo;
}

export function motivoValido(s: string) {
  const texto = s.trim();
  return texto.length >= 8 && texto.length <= 300 && texto.replace(/[^\p{L}\p{N}]/gu, "").length >= 5 &&
    !/[\r\n\t]/.test(texto);
}

export function filasIguales(datos: LecturaPdf) {
  const previas = new Set<string>();
  return datos.lines.some((linea) => {
    const clave = JSON.stringify([linea.date, linea.amount, linea.reference.trim(), linea.description.trim()]);
    if (previas.has(clave)) return true;
    previas.add(clave);
    return false;
  });
}
