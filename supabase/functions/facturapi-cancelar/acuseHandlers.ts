/**
 * Handlers de "solo descargar acuse" (XML y PDF). Extraídos de `index.ts` para
 * respetar el límite Power-of-10 (<200 líneas por función).
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { authorizeOrgRole, ROLES_EMISOR_FISCAL } from "../_shared/auth.ts";
import { getFacturapiClient } from "../_shared/facturapiClient.ts";
import { descargarAcuseCancelacion } from "../_shared/descargarAcuse.ts";
import { descargarAcuseCancelacionPdf } from "./descargarAcusePdf.ts";
import { fetchOrgSlug } from "../_shared/orgSlug.ts";
import { jsonResponse } from "../_shared/response.ts";

export async function handleDescargarAcusePdf(
  supabase: SupabaseClient,
  userId: string,
  facturaId: string,
  cors: Record<string, string>,
  adminClient: SupabaseClient = supabase,
): Promise<Response> {
  const { data: facp, error: facpErr } = await supabase
    .from("facturas")
    .select("id, facturapi_id, organization_id, estado, numero, ambiente, deleted_at")
    .eq("id", facturaId)
    .maybeSingle();
  if (facpErr || !facp) return jsonResponse({ error: "factura_not_found" }, 404, cors);
  if (!(await authorizeOrgRole(adminClient, userId, facp.organization_id, ROLES_EMISOR_FISCAL))) {
    return jsonResponse({ error: "forbidden" }, 403, cors);
  }
  if (facp.deleted_at) {
    return jsonResponse({ error: "factura_eliminada", message: "La factura fue eliminada." }, 404, cors);
  }
  if (!facp.facturapi_id || facp.facturapi_id.startsWith("PENDING:")) {
    return jsonResponse({ error: "no_timbrada" }, 409, cors);
  }
  if (facp.estado !== "Cancelada" && facp.estado !== "Sustituida") {
    return jsonResponse({ error: "no_cancelada", message: "La factura aún no está cancelada." }, 409, cors);
  }
  const ambiente = facp.ambiente === "sandbox" || facp.ambiente === "live" ? facp.ambiente : undefined;
  const clip = await getFacturapiClient(adminClient, facp.organization_id, ambiente);
  if (!clip.ok) return jsonResponse({ error: clip.data.error, message: clip.data.message }, clip.data.status, cors);
  const pdfRes = await descargarAcuseCancelacionPdf(facp.facturapi_id, clip.data.apiKey);
  if (!pdfRes.ok) {
    if (pdfRes.reason === "not_ready") {
      return jsonResponse({
        error: "acuse_pdf_no_disponible",
        message: "El SAT aún no ha emitido el acuse en PDF. Intenta más tarde o usa 'Reintentar acuse'.",
      }, 404, cors);
    }
    return jsonResponse({ error: "facturapi_error", status: pdfRes.status }, 502, cors);
  }
  const orgSlug = await fetchOrgSlug(supabase, facp.organization_id);
  const filename = `${orgSlug}_acuse-cancelacion-${(facp.numero ?? facp.id).replace(/[^A-Za-z0-9._-]+/g, "_")}.pdf`;
  return new Response(pdfRes.pdf, {
    status: 200,
    headers: {
      ...cors,
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Access-Control-Expose-Headers": "Content-Disposition",
    },
  });
}

export async function handleDescargarAcuseXml(
  supabase: SupabaseClient,
  userId: string,
  facturaId: string,
  cors: Record<string, string>,
  adminClient: SupabaseClient = supabase,
): Promise<Response> {
  const { data: fac, error: facErr } = await supabase
    .from("facturas")
    .select("id, facturapi_id, organization_id, estado, ambiente, deleted_at")
    .eq("id", facturaId)
    .maybeSingle();
  if (facErr || !fac) return jsonResponse({ error: "factura_not_found" }, 404, cors);
  if (!(await authorizeOrgRole(adminClient, userId, fac.organization_id, ROLES_EMISOR_FISCAL))) {
    return jsonResponse({ error: "forbidden" }, 403, cors);
  }
  if (fac.deleted_at) {
    return jsonResponse({ error: "factura_eliminada", message: "La factura fue eliminada." }, 404, cors);
  }
  if (!fac.facturapi_id || fac.facturapi_id.startsWith("PENDING:")) {
    return jsonResponse({ error: "no_timbrada" }, 409, cors);
  }
  if (fac.estado !== "Cancelada" && fac.estado !== "Sustituida") {
    return jsonResponse({ error: "no_cancelada", message: "La factura aún no está cancelada." }, 409, cors);
  }
  const ambiente = fac.ambiente === "sandbox" || fac.ambiente === "live" ? fac.ambiente : undefined;
  const cli = await getFacturapiClient(adminClient, fac.organization_id, ambiente);
  if (!cli.ok) return jsonResponse({ error: cli.data.error, message: cli.data.message }, cli.data.status, cors);
  const acuseSolo = await descargarAcuseCancelacion(fac.facturapi_id, cli.data.apiKey);
  const updateQuery = acuseSolo.xml
    ? supabase
      .from("facturas")
      .update({
        acuse_cancelacion_xml: acuseSolo.xml,
        acuse_cancelacion_fecha: new Date().toISOString(),
        acuse_cancelacion_status: acuseSolo.status,
      })
      .eq("id", fac.id)
      .eq("organization_id", fac.organization_id)
      .is("deleted_at", null)
    : supabase
      .from("facturas")
      .update({ acuse_cancelacion_status: acuseSolo.status })
      .eq("id", fac.id)
      .eq("organization_id", fac.organization_id)
      .is("deleted_at", null)
      .is("acuse_cancelacion_xml", null);
  const { error: updErr2 } = await updateQuery;
  if (updErr2) return jsonResponse({ error: "db_update_failed" }, 500, cors);
  return jsonResponse({
    ok: true,
    acuse_status: acuseSolo.status,
    acuse_guardado: !!acuseSolo.xml,
  }, 200, cors);
}
