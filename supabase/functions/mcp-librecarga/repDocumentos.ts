import { z } from "npm:zod@4.6.7";
import { Buffer } from "node:buffer";
import type { Invoke } from "./handler.ts";
import { habilitadoRep, type CanalRep } from "./repAcciones.ts";
import { falloCuota } from "./cuota.ts";

const uuid = z.guid().toUpperCase().refine(id => id !== "00000000-0000-0000-0000-000000000000");
const seleccion = z.strictObject({ cuenta: z.uuid().toLowerCase(), uuid });
const lote = z.strictObject({
  documentos: z.array(seleccion).min(1).max(10).refine(d => new Set(d.map(v => v.uuid)).size === d.length),
  referencia: z.uuidv4().toLowerCase(),
  confirmar: z.literal(true),
});
export const documentosRep = [
  {
    name: "lc_descargar_xml_rep", action: "descargar_xml_rep", schema: seleccion,
    description: "Descarga a petición expresa un REP real por cuenta y UUID exacto, incluso un sustituto pendiente. Entrega el XML como recurso adjunto. Usa el respaldo y consulta Facturapi sólo si falta. Para la Bóveda usa lc_transferir_reps_librepaq sin descargar el archivo al chat.",
  },
  {
    name: "lc_transferir_reps_librepaq", action: "transferir_reps", schema: lote,
    description: "Envía sólo los XML de 1 a 10 REP a la Bóveda vinculada. Muestra los UUID y pide autorización expresa. Usa la referencia de lp_autorizar_reps_librecarga para esa lista. Si se pierde la respuesta reintenta con los mismos datos. Sin pólizas ni cambios de pausa.",
  },
] as const;
const acuse = z.strictObject({
  resultados: z.array(z.strictObject({ uuid, estado: z.enum(["archivado", "existente"]) })).min(1).max(10),
});
const cuentas = z.object({ cuentas: z.array(z.object({ id: z.guid().toLowerCase() })) });
type Seleccion = z.infer<typeof seleccion>;
type Documento = { uuid: string; xml: string };
export interface ArchivosRep {
  organizacion(cuenta: string): Promise<string>;
  cargar(doc: Seleccion & { org: string }): Promise<string>;
  enviar(body: { org: string; referencia: string; documentos: Documento[] }): Promise<unknown>;
}

// La consulta autorizada comparte la cuota del resto de MCP. Ninguna identidad,
// organización, ruta, credencial o contenido XML procede del cliente.
async function autorizar(canal: CanalRep, invoke: Invoke, digest: string, docs: Seleccion[]) {
  if (!canal.archivos || !await habilitadoRep(canal, digest)) return null;
  const res = await invoke(digest, "consultar", {});
  const cuota = falloCuota(res);
  if (cuota) return cuota;
  const permitidas = cuentas.safeParse(res.data);
  if (res.error || !permitidas.success || !docs.every(d => permitidas.data.cuentas.some(c => c.id === d.cuenta))) return null;
  return z.guid().parse(await canal.archivos.organizacion(docs[0].cuenta));
}

async function reunir(archivo: ArchivosRep, org: string, lista: Seleccion[]) {
  const documentos: Documento[] = [];
  let total = 0;
  for (const sel of lista) {
    const xml = await archivo.cargar({ ...sel, org });
    const bytes = Buffer.byteLength(xml, "utf8");
    total += bytes;
    if (!bytes || bytes > 1_048_576 || total > 5_242_880) throw new Error("MCP_REP_XML");
    documentos.push({ uuid: sel.uuid, xml });
  }
  return documentos;
}

async function adjuntar({ uuid, xml }: Documento) {
  const bytes = Buffer.from(xml, "utf8");
  const sha256 = Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");
  const nombre = "REP-" + uuid + ".xml";
  return {
    data: { uuid, nombre, bytes: bytes.length, sha256 },
    recurso: { uri: "librecarga://rep/" + nombre, mimeType: "application/xml", blob: bytes.toString("base64") },
  };
}

export async function ejecutarDocumento(canal: CanalRep, invoke: Invoke, digest: string, accion: string, args: unknown) {
  let error = "MCP_REP_PERMISO";
  try {
    const envio = accion === "transferir_reps" ? lote.parse(args) : null;
    const lista = envio?.documentos ?? [seleccion.parse(args)];
    const org = await autorizar(canal, invoke, digest, lista);
    if (!org || !canal.archivos) return { data: null, error };
    if (typeof org !== "string") return { data: null, ...org };
    error = "MCP_REP_XML";
    const documentos = await reunir(canal.archivos, org, lista);
    error = "MCP_REP_PERMISO";
    const vigente = await autorizar(canal, invoke, digest, lista);
    if (vigente && typeof vigente !== "string") return { data: null, ...vigente };
    if (org !== vigente) return { data: null, error };
    if (!envio) return await adjuntar(documentos[0]);
    error = "MCP_REP_BOVEDA";
    const body = { org, referencia: envio.referencia, documentos };
    if (Buffer.byteLength(JSON.stringify(body)) > 7_000_000) return { data: null, error: "MCP_REP_XML" };
    const data = acuse.parse(await canal.archivos.enviar(body));
    if (data.resultados.length !== lista.length || data.resultados.some((r, i) => r.uuid !== lista[i].uuid)) {
      return { data: null, error };
    }
    return { data };
  } catch {
    return { data: null, error };
  }
}
