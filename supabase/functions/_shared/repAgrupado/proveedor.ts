import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { z } from "npm:zod@4.6.7";
import { getFacturapiClient, withFacturapiTimeout } from "../facturapiClient.ts";
import { consultarPerfilProveedor } from "../facturapiPerfilProveedor.ts";
import { exigirInvoices, type FacturapiInvoicesApi, type FacturapiInvoiceLike } from "../facturapiSdk.ts";
import { comprobarIdentidadRep } from "../estadoSustitucionRep.ts";
import { obtenerXmlRep } from "../archivoRep.ts";
import { prepararSolicitudTimbradoIsr } from "../solicitarTimbradoIsr.ts";
import { ErrorAgrupado, exigir, type Resumen } from "./contrato.ts";
import type { Servicios } from "./flujo.ts";

const idPac = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const pago = z.object({ type: z.literal("pago"), data: z.array(z.object({
  related_documents: z.array(z.object({ uuid: z.guid().toLowerCase() })).min(1),
})).min(1) });
const complementos = z.array(pago).min(1);
const paginaNumerada = z.object({
  page: z.int().nonnegative(),
  total_pages: z.int().nonnegative(),
  total_results: z.int().nonnegative(),
  totals_are_capped: z.literal(false).optional(),
  previous_cursor: z.null().optional(),
  next_cursor: z.null().optional(),
});
type Busqueda = Pick<FacturapiInvoicesApi, "list" | "retrieve">;

async function contrastar(api: Busqueda, doc: FacturapiInvoiceLike, facturas: Set<string>, leidos: Set<string>) {
  const id = idPac.parse(doc.id);
  exigir(!leidos.has(id), "PROVEEDOR");
  leidos.add(id);
  const rep = doc.complements ? doc : await withFacturapiTimeout("invoices.retrieve", api.retrieve(id));
  exigir(rep.id === id && rep.type === "P" && rep.livemode === true, "PROVEEDOR");
  if (rep.status === "canceled" && rep.cancellation_status === "accepted") return;
  for (const c of complementos.parse(rep.complements)) {
    for (const p of c.data) {
      exigir(p.related_documents.every(d => !facturas.has(d.uuid)), "DUPLICADO");
    }
  }
}

// Se busca por el RFC, no por el folio: una serie distinta puede tener el mismo número.
// Ninguna respuesta incompleta del proveedor equivale a ausencia de REP.
export async function comprobarPrevios(api: Busqueda, s: Resumen) {
  const facturas = new Set(s.facturas.map(f => f.uuid));
  const leidos = new Set<string>();
  let cantidad: number | undefined;
  for (let page = 1; page <= 20; page++) {
    const r = await withFacturapiTimeout("invoices.list", api.list({ type: "P", q: s.receptor, page, limit: 100 }));
    const meta = paginaNumerada.safeParse(r);
    exigir(meta.success && Array.isArray(r.data), "PROVEEDOR");
    const { page: recibida, total_pages, total_results } = meta.data;
    // Facturapi puede responder página 0 cuando la primera búsqueda no tiene coincidencias.
    if (page === 1 && total_results === 0) {
      exigir(recibida <= 1 && total_pages === 0 && r.data.length === 0, "PROVEEDOR");
      return;
    }
    cantidad ??= total_results;
    exigir(cantidad === total_results && recibida === page && page <= total_pages && r.data.length > 0, "PROVEEDOR");
    for (const doc of r.data) await contrastar(api, doc, facturas, leidos);
    if (leidos.size === cantidad && total_pages === page) return;
    exigir(page < total_pages && leidos.size < cantidad, "PROVEEDOR");
  }
  throw new ErrorAgrupado("PROVEEDOR");
}

export async function proveedor(db: SupabaseClient, org: string, emisor: string): ReturnType<Servicios["proveedor"]> {
  // No forzar una credencial de producción si la organización está en pruebas.
  const resultado = await getFacturapiClient(db, org);
  exigir(resultado.ok && resultado.data.ambiente === "live", "PROVEEDOR");
  const { apiKey, client, facturapiOrgId } = resultado.data;
  const perfil = await consultarPerfilProveedor(apiKey);
  exigir(facturapiOrgId && perfil.facturapi_org_id === facturapiOrgId && perfil.rfc === emisor, "PROVEEDOR");
  const api = exigirInvoices(client, "list", "retrieve", "create");
  const solicitar = prepararSolicitudTimbradoIsr(client);
  return {
    identidad: facturapiOrgId,
    comprobarPrevios: resumen => comprobarPrevios(api, resumen),
    async crear(carga, clave) {
      const r = await solicitar(carga, clave);
      if (r.tipo !== "respuesta") return null;
      return idPac.parse(r.remoto.id);
    },
    async localizar(clave) {
      const r = await withFacturapiTimeout("invoices.list", api.list({ type: "P", external_id: clave, limit: 2 }));
      if (r.total_results !== 1 || r.data.length !== 1 || r.data[0].external_id !== clave) return null;
      return idPac.parse(r.data[0].id);
    },
    async descargar(id, clave, s) {
      idPac.parse(id);
      const r = await withFacturapiTimeout("invoices.retrieve", api.retrieve(id));
      const rep = z.guid().toLowerCase().parse(r.uuid);
      comprobarIdentidadRep(r, id, rep, "live", facturapiOrgId);
      exigir(r.external_id === clave && r.status === "valid" && r.cancellation_status === "none"
        && r.series === "P" && r.folio_number && Number.isSafeInteger(r.folio_number) && r.folio_number > 0, "PENDIENTE");
      const xml = await obtenerXmlRep(db, { org, proveedor: id, uuid: rep.toUpperCase(), ambiente: "live",
        factura: s.facturas[0].uuid, receptor: s.receptor });
      return { proveedor: id, rep, folio: r.series + r.folio_number, xml };
    },
  };
}
