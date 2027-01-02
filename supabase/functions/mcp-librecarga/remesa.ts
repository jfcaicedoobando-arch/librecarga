import { z } from "npm:zod@4.6.7";
import type { Lector } from "./lecturas.ts";
import { cantidad, fecha, folio, importe, linkBanco, linkCobro, moneda } from "./paginas.ts";
import { usoApunte, usoReintegro } from "./repEnBanco.ts";

const id = z.uuid().transform(x => x.toLowerCase());
const suma = z.number().positive().lt(1e12).multipleOf(0.01);
const revision = z.string().regex(/^[0-9a-f]{64}$/);
const version = z.int().positive().max(2147483647);
const entrada = z.strictObject({
  cuenta: id, revision: revision.optional().describe("Para confirmar que el reparto no cambió, envía la revisión de la simulación anterior."),
  depositos: z.array(z.strictObject({
    linea: id, statementId: id, version, aviso: id.optional(),
    partidas: z.array(z.strictObject({ movimiento: id, importe: suma })).max(50).optional(),
  })).min(1).max(10),
});
const documento = z.object({ factura: id, pago: id, folio, monto: z.number(), estadoRep: z.string().nullable() });
const partida = z.object({
  movimiento: id, importe: suma, elegible: z.boolean(), documentos: z.array(documento), ...usoApunte,
  motivoElegibilidad: z.enum(["disponible","sin_saldo","ignorado","revisar_cobro"]),
  documentosTruncados: z.boolean(),
});
const saldos = { disponible: importe, simulado: importe, remanente: importe, exceso: importe };
const deposito = z.object({
  ...saldos, linea: id, fecha, statementId: id, version, moneda, banco: importe, elegible: z.boolean(),
  requiereAviso: z.boolean(), estadoAviso: z.enum(["no_requerido","vigente","faltante","desactualizado"]),
  aviso: id.nullable(), incompleta: z.boolean(), candidatos: z.array(id).optional(),
  ambigua: z.boolean().optional(), partidas: z.array(partida),
});
const respuesta = z.object({
  corte: fecha, zonaHoraria: z.literal("America/Mexico_City"), cuenta: id, revision, viable: z.boolean(), soloErp: z.boolean(),
  numeroPartidas: cantidad, movimientos: z.array(z.object({ ...saldos, movimiento: id })), depositos: z.array(deposito),
});

export const remesa: Lector = {
  name: "lc_simular_remesa",
  description: "Simula depósitos verificados contra apuntes elegidos por ID e importe. Sin partidas, muestra candidatos sin elegir por ti. Valida avisos y capacidad conjunta. No crea vínculos ni solicitudes. Revisa cada remesa completa en el ERP, sin fraccionarla. " + usoReintegro,
  schema: entrada,
  salida(r, base) {
    const x = respuesta.parse(r);
    return {
      ...x, paso: x.viable ? "Revisar en el ERP y volver a consultar después de decidir."
        : "Comprobar saldos, identificación explícita de movimientos y avisos antes de vincular.",
      depositos: x.depositos.map(d => ({
        ...d, url: linkBanco(base, x.cuenta, d.fecha, d.linea).href,
        partidas: d.partidas.map(q => ({ ...q, importe: q.importe.toFixed(2),
          documentos: q.documentos.map(f => ({ ...f, monto: f.monto.toFixed(2), url: linkCobro(base, f.factura, f.pago).href })),
        })),
      })),
    };
  },
};
