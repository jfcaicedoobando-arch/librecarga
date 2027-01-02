import { z } from "npm:zod@4.6.7";
import type { Lector } from "./lecturas.ts";
import { cantidad, codigo, cursor, fecha, folio, importe, moneda, paginacion } from "./paginas.ts";

const estado = z.enum([
  "Cotización", "Borrador", "Confirmado", "En Tránsito", "Llegada", "En Proceso", "Por liquidar",
  "Cerrado", "En Aduana", "Entregado", "Cancelado", "Arribo", "EIR",
]);
const seguimiento = z.enum(["pendiente", "revisado", "retenido_legal"]);
const instante = z.iso.datetime({ offset: true });
const id = z.uuid();
const embarque = z.object({ id, expediente: folio });
const baja = z.object({
  facturas: cantidad, cxp: cantidad, pagos_cxc: cantidad, pagos_cxp: cantidad,
  notas_credito_cxc: cantidad, notas_credito_cxp: cantidad, comisiones_definitivas: cantidad,
  proformas: cantidad, cerrado: z.boolean(), bloqueado: z.boolean(),
});
const fila = embarque.extend({
  estado, fechaAlta: fecha, eta: fecha.nullable(), cerrado: instante.nullable(), reabierto: instante.nullable(),
  papelera: z.boolean(), seguimiento, consolidadoEn: id.nullable(),
  checklist: z.array(z.object({ regla: codigo, ok: z.boolean() })), observaciones: z.array(codigo),
  sinComprobar: z.array(codigo), baja: baja.nullable(),
  documentosPendientes: cantidad, documentosAdjuntos: cantidad, garantias: cantidad,
  accion: z.enum([
    "retener_legal", "en_papelera", "conservar_historial", "candidato_cierre", "cierre_condicionado",
    "revisar_cierre", "evaluar_baja", "revisar_historico", "dar_seguimiento",
  ]),
});

const auditoria: Lector = {
  name: "lc_auditar_embarques",
  description: "Ordena expedientes por fecha de alta y muestra el checklist de cierre y los bloqueos de baja. Incluye cerrados, cancelados y papelera. El orden se pagina con un corte estable. La evaluación aplica a los datos vigentes. Una recomendación requiere revisar la evidencia.",
  schema: z.strictObject({
    embarque: id.optional(), inicio: fecha.optional(), fin: fecha.optional(),
    estado: estado.optional(), cursor: cursor.optional(),
  }).refine(p => p.embarque ? !p.inicio && !p.fin && !p.estado : !!p.inicio === !!p.fin),
  salida(datos, base) {
    const r = z.object({ ...paginacion, filas: z.array(fila).max(15) }).parse(datos);
    return { ...r, filas: r.filas.map(f => {
      const url = new URL("/embarques/" + f.id, base);
      return {
        ...f, url: url.href,
        urlRevisarBaja: f.accion === "evaluar_baja" ? new URL("?accion=revisar-baja", url).href : null,
        urlConsolidacion: f.consolidadoEn ? new URL("/embarques/" + f.consolidadoEn, base).href : null,
      };
    }) };
  },
};

const tramo = z.object({ desde: cantidad, hasta: cantidad.nullable(), importe, moneda });
const estimacion = z.object({
  costo: importe.nullable(), monedaCosto: moneda.nullable(), ventaUsd: importe.nullable(),
  tramosCosto: z.array(tramo), tramosVenta: z.array(tramo), fechaTarifa: fecha,
});
const contenedor = z.object({
  tipo: z.literal("contenedor"), id, numero: folio, descarga: fecha.nullable(), devolucion: fecha.nullable(),
  diasLibres: z.int().nullable(), fuenteDiasLibres: z.enum(["contenedor", "tarifa_actual"]).nullable(),
  diasPermanencia: cantidad.nullable(), diasExcedidos: cantidad.nullable(), estimacion: estimacion.nullable(),
});
// Limitar campos históricos de texto libre. No se devuelven motivos legales ni archivos.
const valorSeguro = z.string().nullish().transform(v => v && /^[\p{L}\d _-]{1,60}$/u.test(v) ? v : null);
const cargo = z.object({
  tipo: z.enum(["costo", "venta"]), id, contenedor: id.nullable(), origen: valorSeguro, importe, moneda,
  estado: valorSeguro, autorizacion: valorSeguro, autorizadaEn: instante.nullable(), autorizadaPor: id.nullable(),
  retirado: z.boolean(), superado: z.boolean(), facturas: z.array(id), proforma: id.nullable().optional(),
});
const resumenDemoras = embarque.extend({
  fechasFclAplican: z.boolean().nullable(), eventoDescarga: fecha.nullable(), eventoEntrega: fecha.nullable(),
  retenidoLegal: z.boolean(), evidenciaFechas: z.enum(["adjuntos_por_revisar", "sin_soporte_identificado"]),
});
const demoras: Lector = {
  name: "lc_auditar_demoras",
  description: "Revisa fechas capturadas por contenedor, eventos de seguimiento, días libres, tarifas y cargos de costo y venta con su autorización. La estimación usa el tabulador actual cuando las fechas y tarifas son suficientes. Los eventos de entrega no acreditan la devolución. Sólo lectura.",
  schema: z.strictObject({ embarque: id, cursor: cursor.optional() }),
  salida(datos, base) {
    const r = z.object({
      ...paginacion, resumen: resumenDemoras, filas: z.array(z.union([contenedor, cargo])).max(20),
    }).parse(datos);
    return { ...r, url: new URL("/embarques/" + r.resumen.id + "?tab=documentos", base).href };
  },
};

export const lecturasAuditoria: readonly Lector[] = [auditoria, demoras];
