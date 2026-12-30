import type { ArchivosRep } from "./repDocumentos.ts";
import { loadRepXml } from "../_shared/descargarRep.ts";
import { fiscalRfc, type Link, request, requireResult, type SupabaseClient } from "../_shared/librepaqCliente.ts";

export function archivosRep(db: SupabaseClient): ArchivosRep {
  return {
    async organizacion(cuenta) {
      const row = requireResult(await db.from("cuentas_bancarias").select("organization_id")
        .eq("id", cuenta).eq("activa", true).is("deleted_at", null).single());
      if (!row) throw new Error("MCP_ACCESO");
      return row.organization_id;
    },
    cargar: doc => loadRepXml(db, doc),
    async enviar(body) {
      const link: Link | null = requireResult(await db.from("lp_connections").select("*").eq("org", body.org).single());
      if (!link?.company || !link.conciliacion_2027 || !["active", "paused"].includes(link.state) ||
        link.suspended || link.remote_suspended || link.rfc !== await fiscalRfc(db, body.org)) {
        throw new Error("MCP_ACCESO");
      }
      // Esta ruta de documentos no ejecuta sincronización, ni modifica el cursor de eventos.
      return await request(link, "rep-xml", body);
    },
  };
}
