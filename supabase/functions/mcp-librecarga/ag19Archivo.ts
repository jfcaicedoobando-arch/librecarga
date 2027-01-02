import type { Invoke } from "./handler.ts";
import { falloCuota } from "./cuota.ts";
import { fiscalRfc, type Link, request, requireResult, type SupabaseClient } from "../_shared/librepaqCliente.ts";
import {
  type Archivo, comprobarOriginal, contextoArchivo, localizar, seleccionArchivo,
} from "../_shared/ag19Boveda.ts";

function expediente(db: SupabaseClient): Archivo {
  const storage = db.storage.from("documentos");
  return {
    async canjear(ctx, s) {
      const link: Link | null = requireResult(await db.from("lp_connections").select("*").eq("org", ctx.org).single());
      if (!link?.company || !link.conciliacion_2027 || !["active", "paused"].includes(link.state) ||
        link.suspended || link.remote_suspended || link.rfc !== await fiscalRfc(db, ctx.org)) {
        throw new Error("MCP_ACCESO");
      }
      // El servidor remoto consume la referencia sólo tras verificar las dos identidades.
      const doc: unknown = await request(link, "xml-original", {
        org: ctx.org, referencia: s.referencia, uuid: s.uuid, receptor: ctx.rfcCliente,
      });
      return comprobarOriginal(doc, ctx, s.uuid, link.company, link.rfc);
    },
    async buscar(ctx, s, doc) {
      const archivos = requireResult(await db.from("cliente_documentos").select("id,nombre,archivo,tamano_bytes")
        .eq("organization_id", ctx.org).eq("cliente_id", s.cliente).is("deleted_at", null)
        .or("nombre.ilike.*.xml,mime_type.eq.application/xml,mime_type.eq.text/xml").limit(31));
      if (!archivos) throw new Error("MCP_REVISAR");
      return localizar(archivos, s, doc, async path => requireResult(await storage.download(path)));
    },
    async guardar(ctx, s, doc) {
      // La ruta estable y upsert desactivado impiden dos altas simultáneas.
      const nombre = "CFDI-" + doc.folio + "-" + s.uuid + ".xml";
      const path = "clientes/" + s.cliente + "/boveda-" + s.uuid + ".xml";
      requireResult(await storage.upload(path, doc.bytes, { contentType: "application/xml", upsert: false }));
      const { data, error } = await db.from("cliente_documentos").insert({
        organization_id: ctx.org, cliente_id: s.cliente, tipo: "Otro", nombre, archivo: path,
        mime_type: "application/xml", tamano_bytes: doc.bytes.length, fecha_documento: doc.fecha,
        notas: "Bóveda de LibrePaq · ERP anterior · Soporte pendiente de cotejo fiscal.",
        uploaded_by: ctx.actor,
      }).select("id").single();
      if (error || !data) {
        // Una respuesta perdida puede ocultar un INSERT confirmado. Conservar ese archivo.
        const previo = requireResult(await db.from("cliente_documentos").select("id").eq("archivo", path)
          .eq("organization_id", ctx.org).eq("cliente_id", s.cliente).maybeSingle());
        if (previo) return previo.id;
        await storage.remove([path]);
        throw new Error("MCP_REVISAR");
      }
      return data.id;
    },
  };
}

export function conArchivo(invoke: Invoke, db: SupabaseClient): Invoke {
  return conExpediente(invoke, expediente(db));
}

export function conExpediente(invoke: Invoke, archivo: Archivo): Invoke {
  return async (digest, accion, args) => {
    if (accion === "ag19_archivo_contexto") return { data: null, error: "MCP_ACCESO" };
    if (accion !== "archivar_xml_boveda") return invoke(digest, accion, args);
    const s = seleccionArchivo.safeParse(args);
    if (!s.success) return { data: null, error: "MCP_DATOS" };
    const leer = async () => {
      const r = await invoke(digest, "ag19_archivo_contexto", s.data);
      return { contexto: r.error ? null : contextoArchivo.safeParse(r.data).data, cuota: falloCuota(r) };
    };
    try {
      const { contexto: ctx, cuota } = await leer();
      if (cuota) return { data: null, ...cuota };
      if (!ctx) return { data: null, error: "MCP_ACCESO" };
      const doc = await archivo.canjear(ctx, s.data);
      const previo = await archivo.buscar(ctx, s.data, doc);
      // La referencia ya se canjeó. Conservar la salida no reintentable de esta revalidación.
      const { contexto: actual } = await leer();
      if (!actual || actual.org !== ctx.org || actual.actor !== ctx.actor || actual.rfcCliente !== ctx.rfcCliente) {
        return { data: null, error: "MCP_ACCESO" };
      }
      const documento = previo ?? await archivo.guardar(ctx, s.data, doc);
      return { data: { cliente: s.data.cliente, uuid: s.data.uuid, documento, estado: previo ? "existente" : "archivado" } };
    } catch {
      return { data: null, error: "MCP_REVISAR" };
    }
  };
}
