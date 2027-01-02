import { z } from "npm:zod@4.6.7";
import type { Lector } from "./lecturas.ts";
import { cantidad, codigo, cursor, fecha, importe, linkBanco, mes, moneda, paginacion } from "./paginas.ts";
import { reintegroConciliado, usoApunte, usoReintegro } from "./repEnBanco.ts";

const id = z.uuid();
const pagina = cantidad.max(9999);
const causa = z.enum(["remanente", "aclaracion", "sin_aviso", "lote", "sin_determinar"]);
const entrada = z.strictObject({
  mes, cuenta: id.optional(), moneda: moneda.optional(), causa: causa.optional(), cursor: cursor.optional(),
  linea: id.optional(), lote: id.optional().describe("Lote a cotejar expresamente con esta línea de la misma cuenta y fecha."), statementId: id.optional(), version: z.int().positive().optional(),
  paginaHistorial: pagina.optional(), aplicacion: id.optional(), paginaDocumentos: pagina.optional(),
}).refine(p => p.linea
  ? !!(p.cuenta && p.statementId && p.version && !p.cursor) && !!p.aplicacion === (p.paginaDocumentos !== undefined)
  : [p.lote, p.statementId, p.version, p.aplicacion, p.paginaHistorial, p.paginaDocumentos].every(x => x === undefined));

const detalle = z.object({
  source_id: id, totalHistorial: cantidad, paginaHistorial: pagina, siguienteHistorial: cantidad.nullable(), reintegroConciliado,
  historial: z.array(z.object({
    id, movimiento: id.nullable(), estado: codigo, importe: z.number(), siguienteDocumentos: cantidad.nullable(), ...usoApunte,
    documentos: z.array(z.object({ pago: id, documento: id, clase: z.enum(["cobro","pago"]), moneda, importe: z.number() })),
  })),
});
const cobertura = z.object({
  cuenta: id, mes, moneda, estado: codigo, coberturaCompleta: z.boolean(), documentosTruncados: z.boolean(),
  cantidadDocumentos: cantidad, documentos: z.array(z.object({ statementId: id, version: cantidad, estado: codigo })),
});
const lote = z.object({
  id, auxiliar: importe, banco: importe, aplicaciones: importe.nullable(),
  diferenciaAuxiliar: importe.nullable(), diferenciaBanco: importe,
});
const respuesta = z.object({
  ...paginacion, resumen: z.object({
    completa: z.boolean(), meses: z.array(cobertura), conRemanente: cantidad, sinRemanente: cantidad,
    remanentes: z.record(moneda, importe), detalle: detalle.optional(),
  }),
  filas: z.array(z.object({
    id, cuenta: id, statementId: id, version: cantidad, fecha, moneda, importe, aplicado: importe, remanente: importe,
    naturaleza: z.string().max(48).nullable(), motivos: z.array(causa), lotes: z.array(lote).optional(),
  })),
});

const pasos = {
  aclaracion: "Revisar la aclaración abierta.",
  sin_aviso: "Comprobar si procede un aviso de cobro y buscar el soporte.",
  lote: "Cotejar por separado auxiliar, aplicaciones y depósito.",
  sin_determinar: "Verificar origen y soporte antes de clasificar.",
  remanente: "Revisar el saldo por aplicar y sus documentos.",
};

export const excepciones: Lector = {
  name: "lc_excepciones_mes",
  description: "Cobertura bancaria y remanentes por moneda. Cada línea se cuenta una vez. El saldo pendiente por sí solo no indica error. Para historial usa cuenta, linea, statementId y version de la fila. Sigue siguienteHistorial y siguienteDocumentos con su aplicacion. " + usoReintegro,
  schema: entrada,
  salida(r, base) {
    const x = respuesta.parse(r);
    return {
      ...x,
      ...(x.resumen.meses.some(m => m.documentosTruncados) && {
        advertencia: "Cobertura incompleta. Acota por cuenta y verifica los demás documentos en el ERP.",
      }),
      filas: x.filas.map(f => ({ ...f, pasos: f.motivos.map(m => pasos[m]),
        url: linkBanco(base, f.cuenta, f.fecha, f.id).href })),
    };
  },
};
