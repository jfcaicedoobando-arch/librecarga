import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { exigirInvoices, type FacturapiInvoiceLike } from "../facturapiSdk.ts";
import { withFacturapiTimeout, type FacturapiClientResolved } from "../facturapiClient.ts";
import { obtenerEvidenciaTimbradoIsr } from "../evidenciaTimbradoIsr.ts";
import { prepararSolicitudTimbradoIsr } from "../solicitarTimbradoIsr.ts";
import { descargarAcuseCancelacion } from "../descargarAcuse.ts";
import type { Cobro } from "../documentoSustituto.ts";
import { correspondeAcuseRep } from "../acuseSustitucionRep.ts";
import { comprobarIdentidadRep, vigenteSustituto } from "../estadoSustitucionRep.ts";
import type { revisionPendiente } from "./revisionPendiente.ts";
import type { Pasos } from "./pasosSustitucion.ts";

export function proveedor({ db, sdk }: { db: SupabaseClient; sdk: FacturapiClientResolved }, p: Cobro,
  propuesta: Pasos["propuesta"], orgPac: string, revision: ReturnType<typeof revisionPendiente>) {
  const api = exigirInvoices(sdk.client, "retrieve", "list", "cancel");
  async function consultar(id: string, uuid: string) {
    const r = await withFacturapiTimeout("invoices.retrieve", api.retrieve(id));
    return comprobarIdentidadRep(r, id, uuid, p.ambiente, orgPac);
  }
  return {
    original: () => consultar(p.facturapi_rep_id, p.uuid_rep),
    crear: prepararSolicitudTimbradoIsr(sdk.client),
    async recuperar(clave) {
      const r = await withFacturapiTimeout("invoices.list", api.list({ external_id: clave, limit: 2 }));
      const [doc] = r.data;
      if (r.data.length !== 1 || doc.external_id !== clave || !doc.id || !doc.uuid) {
        revision.pendiente("referencia");
        return null;
      }
      return documento(await consultar(doc.id, doc.uuid));
    },
    async comprobar(remoto, claim) {
      if (!remoto.id || !remoto.uuid || remoto.id === p.facturapi_rep_id) return null;
      const evidencia = await obtenerEvidenciaTimbradoIsr({ admin: db, organizationId: p.organization_id,
        claim, remoto, apiKey: sdk.apiKey, ambiente: p.ambiente, facturapiOrgId: orgPac, tipo: "P", carpeta: "rep",
        conciliar: xml => revision.cotejar({ propuesta, claim, remoto, xml, sdk }) });
      if (evidencia.estado !== "confirmado") {
        revision.pendiente(evidencia.datos.motivo);
        return null;
      }
      return { proveedor_nuevo: remoto.id, sustituto: remoto.uuid, folio: remoto.folio_number, serie: remoto.series ?? "",
        timbrado: new Date().toISOString(), respaldo_nuevo: p.organization_id + "/rep/" + remoto.uuid.toUpperCase() + ".xml" };
    },
    async vigente(i) {
      if (!i.proveedor_nuevo || !i.sustituto) return false;
      const r = await consultar(i.proveedor_nuevo, i.sustituto);
      return vigenteSustituto(r, i.id);
    },
    cancelar: params => withFacturapiTimeout("invoices.cancel", api.cancel(p.facturapi_rep_id, params)),
    async acuse() {
      const { xml } = await descargarAcuseCancelacion(p.facturapi_rep_id, sdk.apiKey);
      if (!xml || !correspondeAcuseRep(xml, p.uuid_rep)) return null;
      const ruta = p.organization_id + "/rep/" + p.uuid_rep.toUpperCase() + "-acuse.xml";
      const { error } = await db.storage.from("facturas").upload(ruta, new TextEncoder().encode(xml),
        { contentType: "application/xml", upsert: true });
      return error ? null : ruta;
    },
  } satisfies Omit<Pasos, "revision" | "propuesta" | "intento" | "reservar" | "avanzar">;
}

function documento(r: FacturapiInvoiceLike) {
  return { id: r.id, uuid: r.uuid ?? undefined, external_id: r.external_id ?? undefined, status: r.status,
    series: r.series, folio_number: r.folio_number, total: r.total, currency: r.currency,
    organization: typeof r.organization === "string" ? r.organization : undefined,
    livemode: r.livemode === true, type: String(r.type) };
}
