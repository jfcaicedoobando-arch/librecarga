import { z } from "npm:zod@4.6.7";
import type { Lector } from "./lecturas.ts";
import { cantidad, codigo, cursor, fecha, importe, linkBanco, mes, moneda, paginacion } from "./paginas.ts";
import { paridadPuente } from "./paridad.ts";

const schema = z.strictObject({
  vista: z.enum(["eventos","banco","corte"]),
  inicio: fecha.optional(), fin: fecha.optional(), evento: z.uuid().optional(), cursor: cursor.optional(),
  cuenta: z.uuid().optional(), mes: mes.optional(), libro: z.enum(["tradicional","reconstruido"]).optional(),
  idLibro: z.uuid().optional().describe("El libro reconstruido exige identificar el borrador autorizado."),
  fecha: fecha.optional(), corteCartera: fecha.optional().describe("Fecha real del saldo consultado en lc_cartera."),
}).refine(p => {
  if (p.vista === "eventos") return !!p.inicio && !!p.fin;
  if (p.vista === "corte") return !!p.fecha;
  return !!p.mes && !!p.cuenta && !!p.libro && (p.libro === "reconstruido") === !!p.idLibro;
});

const version = z.string().regex(/^\d{1,18}$/);
const localId = z.string().regex(/^[a-zA-Z0-9._:-]{1,120}$/);
const origen = z.object({
  evento: z.uuid(), version, tipo: codigo, cola: codigo, intentos: cantidad,
  fecha: fecha.nullable(), fechaPreparada: fecha.nullable(), moneda: moneda.nullable(),
  importe: importe.nullable(), polizaAcusada: localId.nullable(), tcPreparado: z.number().nullable(),
  tcVigente: z.number().nullable(), discrepanciaTc: z.boolean().nullable(), paridadPuente,
});
export const recibido = z.object({
  eventId: z.uuid(), version, status: codigo, journalId: localId.nullable(), effectiveDate: fecha,
  kind: codigo, rate: z.union([importe,z.number()]).nullable(),
});
const eventos = z.object({
  ...paginacion, resumen: z.object({ ventanas: cantidad, paginas: cantidad }),
  filas: z.array(origen), destino: z.array(recibido).optional(),
});

function faltaAcuse(f: z.infer<typeof origen>) {
  return !f.polizaAcusada && !["pending","blocked","approved","rejected","linked","superseded"].includes(f.cola);
}

function reporteEventos(r: unknown) {
  const { destino, ...datos } = eventos.parse(r);
  const filas = datos.filas.map(f => {
    const opciones = destino?.filter(x => x.eventId === f.evento);
    const match = opciones?.find(x => x.version === f.version && x.kind === f.tipo);
    return {
      ...f, versionesDestino: opciones?.map(x => x.version) ?? null,
      recepcion: !destino ? "sin_acceso" : match ? "recibido" : "sin_confirmacion",
      acuseFaltante: match ? faltaAcuse(f) : null,
      estadoDestino: match?.status ?? null, polizaDestino: match?.journalId ?? null,
      tcDestino: match?.rate ?? null, fechaDestino: match?.effectiveDate ?? null,
    };
  });
  return { ...datos, filas };
}

const original = z.object({ statementId: z.uuid(), version: cantidad, estado: codigo, huella: z.string() });
const renglon = z.object({
  statementId: z.uuid(), version: cantidad, linea: z.uuid(), fecha, importe, aplicado: importe, remanente: importe,
});
export const cuentaDestino = z.object({
  statementId: z.uuid(), version: cantidad, documentStatus: codigo, bankId: z.uuid(), support: z.string(), currency: moneda,
  receiptMatches: z.boolean(), hasMapping: z.boolean().optional(), integrated: z.boolean(),
});
export const enLibro = z.object({
  sourceId: z.uuid(), date: fecha, amount: importe, incorporated: z.boolean(), stage: codigo,
  applied: importe.nullable(), remaining: importe.nullable(), posted: importe.nullable(),
  journalIds: z.array(localId),
});
const banco = z.object({
  ...paginacion, resumen: z.object({
    cuenta: z.uuid(), moneda, mes, documentosTruncados: z.boolean(), coberturaCompleta: z.boolean(), documentos: z.array(original),
  }),
  filas: z.array(renglon), destino: z.array(cuentaDestino.extend({ lines: z.array(enLibro) })).optional(),
});

function reporteBanco(r: unknown, base: string) {
  const { destino, resumen: h, filas, ...pagina } = banco.parse(r);
  const documentos = h.documentos.map(({ huella, ...d }) => {
    const recibido = destino?.find(x => x.statementId === d.statementId && x.bankId === h.cuenta && x.currency === h.moneda);
    const exacto = recibido?.version === d.version && recibido.receiptMatches && recibido.support === huella;
    return { ...d, versionDestino: recibido?.version ?? null, recibido: destino ? !!exacto : null,
      equivalencia: exacto ? recibido.hasMapping ?? false : null, incorporado: exacto ? recibido.integrated : null };
  });
  const lineas = filas.map(f => {
    const doc = documentos.find(d => d.statementId === f.statementId && d.version === f.version);
    const l = doc?.equivalencia ? destino?.find(x => x.statementId === f.statementId)?.lines.find(x =>
      x.sourceId === f.linea && x.date === f.fecha && Number(x.amount) === Number(f.importe)) : undefined;
    return { ...f, url: linkBanco(base,h.cuenta,h.mes,f.linea).href,
      contabilidad: l ? { incorporada: l.incorporated, aplicado: l.applied, remanente: l.remaining,
        contabilizado: l.posted, polizas: l.journalIds, etapa: l.stage } : null };
  });
  return { ...pagina, resumen: { ...h, documentos }, filas: lineas,
    incompleta: !destino || !h.coberturaCompleta || h.documentosTruncados || documentos.some(d=>!d.equivalencia) ||
      lineas.some(l=>!l.contabilidad) };
}

const metricas = ["cxc","cxp","banks","revenue","costs"] as const;
const saldos = z.record(z.enum(metricas),z.number().nullable());
export const corteRemoto = z.object({
  period: fecha, cutoff: fecha, actual: saldos, coverage: z.object({
    unmapped: z.array(z.enum(metricas)), pending: cantidad, blocked: cantidad, rejected: cantidad,
  }),
});
const cierre = z.object({
  corte: fecha, zonaHoraria: paginacion.zonaHoraria, parcial: z.boolean(), compatible: z.boolean(),
  resumen: z.object({ expected: saldos, cutoff: fecha, sources: cantidad, covered: cantidad, incomplete: cantidad,
    unacknowledged: cantidad }).nullable(), destino: corteRemoto.optional(),
});
function reporteCorte(r: unknown) {
  const { destino: d, resumen: o, ...datos } = cierre.parse(r);
  const filas = metricas.map(indicador => {
    const origen = o?.expected[indicador] ?? null;
    const falta = d?.coverage.unmapped.includes(indicador);
    const destino = falta ? null : d?.actual[indicador] ?? null;
    const diferencia = destino === null || origen === null ? null :
      (Math.round(origen*100)-Math.round(destino*100))/100;
    return { indicador, origen, destino, diferencia, faltaEquivalencia: falta ?? null };
  });
  const sinCubrir = !o?.sources || o.covered !== o.sources || o.incomplete > 0 || o.unacknowledged > 0;
  const pendiente = sinCubrir || !d || d.coverage.pending+d.coverage.blocked+d.coverage.rejected>0 ||
    filas.some(f=>f.diferencia!==0);
  return { ...datos, parcial: datos.parcial || !o || o.cutoff > datos.corte.slice(0,7)+"-01",
    libro: "tradicional", fuentes: ["lp_closing_summary","lc_monthly_exchange"], filas,
    cubiertas: o?.covered ?? null, origenes: o?.sources ?? null, pendiente,
    comparacionCartera: datos.compatible ? "mismo_corte" : "cortes_incompatibles" };
}

export const cotejo: Lector = {
  name: "lc_cotejo_contable",
  description: "Cotejo de lectura. Eventos por inicio y fin (hasta 93 días), banco por cuenta, mes y libro, o corte tradicional por fecha. Sin reenvíos. Ausencia de acuse no demuestra falta de entrega.",
  schema,
  salida(r,base) {
    const info = z.object({ estado: codigo, suspendido: z.boolean(), consulta: schema }).parse(r);
    const vista = info.consulta.vista;
    const reporte = vista === "eventos" ? reporteEventos(r) : vista === "banco" ? reporteBanco(r,base) : reporteCorte(r);
    return { ...info, alcance: r.destino ? "ambos" : "solo_origen", ...reporte };
  },
};
