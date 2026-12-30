import { z } from "npm:zod@4.6.7";
import { escalares } from "./campos.ts";
import type { Invoke } from "./handler.ts";

const id = z.uuid().transform(v => v.toLowerCase());
const pedido = z.strictObject({
  clave: id, cuenta: id, linea: id, statementId: id, version: z.int().positive(),
  motivo: z.string().trim().min(10).max(400), movimiento: id.optional(),
  cliente: id.optional(), documentos: z.array(id).min(1).max(10).optional(),
  tipoCambio: z.number().gt(1).lt(1000).optional(),
});
export const solicitudAg19 = pedido.refine(p => p.cliente
  ? p.documentos && new Set(p.documentos).size === p.documentos.length && !!p.tipoCambio
  : !!p.movimiento && !p.documentos && p.tipoCambio === undefined);

export const herramientasAg19 = [
  {
    name: "lc_archivar_xml_boveda", action: "archivar_xml_boveda",
    description: "Archiva con permiso de preparación un XML de ingreso del ERP anterior en Documentos del cliente. Usa la referencia temporal de LibrePaq. Sin aplicación bancaria ni vínculo fiscal.",
    schema: z.strictObject({ cliente: id, uuid: id, referencia: id }),
  },
  {
    name: "lc_expediente_erp_anterior", action: "ag19_expediente",
    description: "Consulta identificadores de XML archivados y fichas verificadas del cliente. Coteja los UUID y folios de la propuesta. No selecciones por tamaño, orden o fecha.",
    schema: z.strictObject({ cliente: id }),
  },
  {
    name: "lc_preparar_deposito_historico", action: "ag19_preparar",
    description: "Prepara revisión de un abono de agosto 2026. Para cartera migrada indica cliente, documentos XML de su expediente, tipo de cambio del cobro y apunte existente si procede. Para revisar un ignorado indica sólo su movimiento, además de los datos bancarios, clave y motivo. Una persona coteja el aviso y confirma en LibreCarga. Reutiliza la clave sólo en el mismo intento.",
    schema: solicitudAg19,
  },
  {
    name: "lc_estado_deposito_historico", action: "ag19_estado",
    description: "Lee el resultado de la solicitud de depósito histórico. Comprueba su acuse antes de repetir cualquier operación.",
    schema: z.strictObject({ id }),
  },
] as const;

type Data = Record<string, unknown>;

export function salidaAg19(name: unknown, data: Data): Data | undefined {
  if (!herramientasAg19.some(t => t.name === name)) return;
  const out = escalares(data, ["cliente", "documento", "uuid", "estado", "id", "cuenta", "fecha", "linea", "importe",
    "moneda", "movimiento", "modo", "tipoCambio", "efecto", "saldo", "vence", "bloqueo"]);
  if (data.acuse) out.acuse = escalares(data.acuse, ["movimiento", "aplicacion"]);
  if (Array.isArray(data.facturas)) out.facturas = data.facturas.map(f => escalares(f, [
    "id", "folio", "uuid", "documento", "moneda", "subtotal", "iva", "total", "totalMigrado", "estado", "bloqueo",
  ]));
  if (Array.isArray(data.documentos)) out.documentos = data.documentos.map(d => escalares(d, ["id", "fecha", "bytes", "uuidIndicado"]));
  return out;
}

export function enlaceAg19(data: Data, base: string) {
  const archivo = z.object({ cliente: id, documentos: z.array(z.unknown()).optional(), documento: id.optional() }).safeParse(data);
  if (archivo.success && (archivo.data.documentos || archivo.data.documento)) {
    return { ...data, url: new URL("/clientes/" + archivo.data.cliente + "?tab=documentos", base).href };
  }
  const r = z.object({ id, cuenta: id, linea: id, fecha: z.iso.date(), modo: z.enum(["historico", "ignorado"]) }).safeParse(data);
  if (!r.success) return;
  const url = new URL("/tesoreria/conciliacion", base);
  const { cuenta, linea, fecha, id: ag19 } = r.data;
  url.search = new URLSearchParams({ cuenta, mes: fecha.slice(0, 7), linea, ag19 }).toString();
  return { ...data, url: url.href };
}

const fuentes = z.object({ org: z.guid(), actor: z.guid(), rutas: z.record(z.string(), z.string()) });
export type Descargar = (ruta: string) => Promise<Blob | null>;
export async function originales(data: unknown, cliente: unknown, descargar: Descargar) {
  const { org, actor, rutas } = fuentes.parse(data);
  const xmls: Record<string, string> = {};
  for (const [doc, ruta] of Object.entries(rutas)) {
    if (!z.guid().safeParse(doc).success || !ruta.startsWith("clientes/" + cliente + "/") || ruta.includes("..")) {
      throw new Error("AG19_XML");
    }
    const blob = await descargar(ruta);
    if (!blob || blob.size < 1 || blob.size > 1048576) throw new Error("AG19_XML");
    xmls[doc] = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await blob.arrayBuffer());
  }
  return { org, actor, xmls };
}

export function conAg19(invoke: Invoke, descargar: Descargar): Invoke {
  return async (digest, action, args) => {
    if (action !== "ag19_preparar") return invoke(digest, action, args);
    const paths = await invoke(digest, "ag19_fuentes", args);
    if (paths.error || !paths.data || paths.data.error) return paths;
    try {
      const { xmls } = await originales(paths.data, args.cliente, descargar);
      return await invoke(digest, action, { pedido: args, originales: xmls });
    } catch {
      return { data: null, error: "AG19_XML" };
    }
  };
}
