import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { basicAuthHeader, facturapiResolverClient, resolveFacturapiKey } from "./facturapiAuth.ts";
import { comprobarIdentidadRep } from "./estadoSustitucionRep.ts";
import { fiscalRfc } from "./librepaqCliente.ts";
import { validarXmlRep, type IdentidadXmlRep } from "./validarXmlRep.ts";

export type DocumentoRep = Omit<IdentidadXmlRep, "emisor"> & {
  org: string;
  proveedor: string;
  ruta?: string | null;
};

const MIB = 1024 * 1024;
const texto = (bytes: Uint8Array) => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);

async function acotar(body: ReadableStream<Uint8Array> | null, maximo = MIB) {
  if (!body) throw new Error("REP_VACIO");
  const lector = body.getReader();
  const partes = [];
  let longitud = 0;
  try {
    while (true) {
      const { done, value } = await lector.read();
      if (done) break;
      longitud += value.byteLength;
      if (longitud > maximo) {
        await lector.cancel();
        throw new Error("REP_TAMANO");
      }
      partes.push(value);
    }
  } finally {
    lector.releaseLock();
  }
  const bytes = new Uint8Array(longitud);
  let offset = 0;
  for (const parte of partes) {
    bytes.set(parte, offset);
    offset += parte.byteLength;
  }
  return bytes;
}

async function respaldo(db: SupabaseClient, doc: DocumentoRep) {
  const destino = doc.org + "/rep/" + doc.uuid + ".xml";
  const ruta = doc.ruta ?? destino;
  if (ruta.toLowerCase() !== destino.toLowerCase()) throw new Error("REP_RUTA");
  const { data, error } = await db.storage.from("facturas")
    .download(ruta, {}, { signal: AbortSignal.timeout(12_000) }).asStream();
  if (!error) return acotar(data);
  if (error.status === 404 || error.statusCode === "404" || ("code" in error && error.code === "NoSuchKey")) return null;
  throw new Error("REP_RESPALDO");
}

async function remoto(db: SupabaseClient, doc: DocumentoRep, tipo: "pdf" | "xml") {
  const credencial = await resolveFacturapiKey(facturapiResolverClient(db), doc.org, doc.ambiente);
  if (!credencial.ok || credencial.data.ambiente !== doc.ambiente) throw new Error("REP_ORIGEN");
  const { apiKey, baseUrl, facturapiOrgId } = credencial.data;
  const opciones = {
    headers: { Authorization: basicAuthHeader(apiKey) },
    signal: AbortSignal.timeout(25_000),
    redirect: "error" as const,
  };
  const url = baseUrl + "/invoices/" + doc.proveedor;
  const obtener = async (ruta: string, limite?: number) => {
    const respuesta = await fetch(url + ruta, opciones);
    if (respuesta.status !== 200) {
      await respuesta.body?.cancel();
      throw new Error("REP_PROVEEDOR");
    }
    return acotar(respuesta.body, limite);
  };
  if (tipo === "xml") return obtener("/xml");

  // El PDF no ofrece un timbre XML legible. Corroborar la identidad del
  // recurso remoto antes de pedir su representación impresa, aun si se canceló.
  const metadatos = JSON.parse(texto(await obtener("")));
  comprobarIdentidadRep(metadatos, doc.proveedor, doc.uuid, doc.ambiente, facturapiOrgId ?? "");
  const pdf = await obtener("/pdf", 10 * MIB);
  if (texto(pdf.subarray(0, 5)) !== "%PDF-") throw new Error("REP_PDF");
  return pdf;
}

export async function obtenerXmlRep(db: SupabaseClient, doc: DocumentoRep) {
  const emisor = await fiscalRfc(db, doc.org);
  const bytes = await respaldo(db, doc) ?? await remoto(db, doc, "xml");
  const xml = texto(bytes);
  validarXmlRep(xml, { ...doc, emisor });
  return xml;
}

export function obtenerPdfRep(db: SupabaseClient, doc: DocumentoRep) {
  return remoto(db, doc, "pdf");
}
