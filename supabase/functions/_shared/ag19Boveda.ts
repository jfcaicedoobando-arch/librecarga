import { z } from "npm:zod@4.6.7";
import { parseCfdi } from "./cfdiParser.ts";

const rfc = z.string().regex(/^[A-ZÑ&]{3,4}\d{6}[0-9A-Z]{3}$/);
const id = z.uuid().transform(v => v.toLowerCase());
export const seleccionArchivo = z.strictObject({ cliente: id, referencia: id, uuid: id });
export const contextoArchivo = z.strictObject({ org: z.guid(), actor: id, rfcCliente: rfc });
export type Contexto = z.infer<typeof contextoArchivo>;
export type Seleccion = z.infer<typeof seleccionArchivo>;
const original = z.strictObject({
  org: z.guid(), company: z.string().min(1), uuid: id, emisor: rfc, receptor: rfc,
  folio: z.string().regex(/^[1-9][0-9]{0,2}$/).refine(v => Number(v) < 950),
  fecha: z.iso.date(), huella: z.string().regex(/^[a-f0-9]{64}$/),
  xml: z.string().min(1).max(1048576),
});

export async function huellaXml(bytes: Uint8Array<ArrayBuffer>) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

// No confundir la integridad del archivo recibido con vigencia fiscal.
export async function comprobarOriginal(
  value: unknown, ctx: Contexto, uuid: string, company: string, emisor: string,
) {
  const doc = original.parse(value);
  const bytes = new TextEncoder().encode(doc.xml);
  if (doc.org !== ctx.org || doc.company !== company || doc.uuid !== uuid ||
    doc.emisor !== emisor || doc.receptor !== ctx.rfcCliente ||
    bytes.length > 1048576 || await huellaXml(bytes) !== doc.huella) throw new Error("MCP_REVISAR");
  const cfdi = parseCfdi(doc.xml);
  if (cfdi.tipo_comprobante !== "I" || cfdi.serie || cfdi.folio !== doc.folio ||
    cfdi.uuid.toLowerCase() !== uuid || cfdi.emisor.rfc !== emisor ||
    cfdi.receptor.rfc !== ctx.rfcCliente || cfdi.fecha !== doc.fecha) throw new Error("MCP_REVISAR");
  return { bytes, folio: doc.folio, fecha: doc.fecha, huella: doc.huella };
}

export type Original = Awaited<ReturnType<typeof comprobarOriginal>>;
export interface Archivo {
  canjear(ctx: Contexto, s: Seleccion): Promise<Original>;
  buscar(ctx: Contexto, s: Seleccion, doc: Original): Promise<string | null>;
  guardar(ctx: Contexto, s: Seleccion, doc: Original): Promise<string>;
}

export async function localizar(
  archivos: { id: string; nombre: string; archivo: string; tamano_bytes: number | null }[],
  s: Seleccion, doc: Original, descargar: (path: string) => Promise<Blob | null>,
) {
  // También revisar XML cargados manualmente con otros nombres. Si la lista es
  // incompleta o algún candidato no se puede cotejar, no crear otra copia.
  if (archivos.length > 30) throw new Error("MCP_REVISAR");
  let encontrado: string | null = null;
  for (const a of archivos) {
    const prefijo = "clientes/" + s.cliente + "/";
    if (!a.archivo.startsWith(prefijo) || !/^[a-zA-Z0-9._-]+$/.test(a.archivo.slice(prefijo.length)) ||
      (a.tamano_bytes ?? 0) > 1048576) throw new Error("MCP_REVISAR");
    const blob = await descargar(a.archivo);
    if (!blob || !blob.size || blob.size > 1048576) throw new Error("MCP_REVISAR");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (await huellaXml(bytes) === doc.huella) {
      if (encontrado) throw new Error("MCP_REVISAR");
      encontrado = a.id;
    } else if (a.nombre.toLowerCase().includes(s.uuid) ||
      new TextDecoder("utf-8", { fatal: true }).decode(bytes).toLowerCase().includes(s.uuid)) {
      throw new Error("MCP_REVISAR");
    }
  }
  return encontrado;
}
