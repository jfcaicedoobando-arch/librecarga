import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { exigirInvoices, type FacturapiInvoiceLike } from "../_shared/facturapiSdk.ts";
import { withFacturapiTimeout, type FacturapiClientResolved } from "../_shared/facturapiClient.ts";
import { obtenerEvidenciaTimbradoIsr } from "../_shared/evidenciaTimbradoIsr.ts";
import { prepararSolicitudTimbradoIsr } from "../_shared/solicitarTimbradoIsr.ts";
import { descargarAcuseCancelacion } from "../_shared/descargarAcuse.ts";
import { prepararSustitucion, revisionSustitucion, type Cobro } from "../_shared/documentoSustituto.ts";
import { aplicaFiscal, calcularFiscalRep, mensajeFiscalRep } from "../_shared/fuenteFiscalRep.ts";
import { diagnosticoRep, diagnosticoSeguimiento } from "../_shared/diagnosticoRep.ts";
import { consultarVigenciaRep } from "../_shared/vigenciaRep.ts";
import { correspondeAcuseRep } from "../_shared/acuseSustitucionRep.ts";
import { comprobarIdentidadRep, vigenteSustituto } from "../_shared/estadoSustitucionRep.ts";
import { compararMxn } from "./comparativoMxn.ts";
import { revisionPendiente } from "./revisionPendiente.ts";
import { pasoSustitucion, type Intento, type Pasos, type Solicitud } from "./pasosSustitucion.ts";

const tabla = "sustituciones_rep";
const columnas = "id,fase,revision,sustituto,proveedor_nuevo,propuesta_mcp,fiscal";
type Json = (body: unknown, status?: number) => Response;

function persistencia(db: SupabaseClient, pago: Cobro, actor: string, revision: string,
  { solicitud, fiscal }: { solicitud?: string; fiscal?: unknown }) {
  return {
    async reservar(): Promise<Intento> {
      const { data, error } = await db.from(tabla).insert({ pago_id: pago.id,
        organization_id: pago.organization_id, version_pago: pago.updated_at, actor, revision, fiscal,
        ...(solicitud ? { propuesta_mcp: solicitud } : {}),
        original: pago.uuid_rep, proveedor_original: pago.facturapi_rep_id, respaldo_original: pago.rep_xml_backup_path,
      }).select(columnas).single();
      if (error || !data) throw new Error("reserva");
      return data;
    },
    async avanzar(i: Intento, fase: Intento["fase"], campos?: Record<string, unknown>): Promise<Intento> {
      const { data, error } = await db.from(tabla).update({ ...campos, fase,
        ...(fase === "cancelando" ? { cancela: actor } : {}) })
        .eq("id", i.id).eq("pago_id", pago.id).eq("organization_id", pago.organization_id)
        .eq("original", pago.uuid_rep).eq("revision", revision).eq("fase", i.fase).select(columnas).single();
      if (error || !data) throw new Error("transicion");
      return data;
    },
  };
}

function proveedor({ db, sdk }: Entrada, p: Cobro,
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

function errorSustitucion(error: unknown, s: Solicitud) {
  const mensaje = error instanceof Error ? error.message : "";
  const fiscal = mensajeFiscalRep(mensaje);
  if (fiscal) return fiscal;
  if (mensaje === "revision_obsoleta") return "Cambió la revisión o falta validar el abono. Actualiza el estado antes de continuar.";
  if (mensaje === "reserva") return "Revisa el periodo y si existe otra solicitud. Actualiza antes de continuar.";
  if (mensaje === "rep_no_vigente") return "No se confirmó la vigencia. Revisa ambos comprobantes con Contabilidad.";
  return s.sustitucion === "vista" ? "No se pudo cotejar el XML con este pago. Pide a Contabilidad que revise el REP."
    : "No se confirmó el resultado. Actualiza el estado antes de continuar. No repitas la solicitud.";
}

interface Entrada {
  db: SupabaseClient; sdk: FacturapiClientResolved; actor: string;
  id: string; org: string; s: Solicitud; json: Json;
}

async function validarPropuestaMcp(db: SupabaseClient, pago: Cobro, revision: string,
  solicitud: string, actual: { propuesta_mcp?: string | null } | null) {
  if (!solicitud || typeof solicitud !== "string") return false;
  // Tras el inicio, expirar la propuesta no debe impedir concluir la operación fiscal.
  if (actual) return actual.propuesta_mcp === solicitud;
  const vigente = await db.rpc("mcp_validar_propuesta_rep", {
    p_solicitud: solicitud, p_org: pago.organization_id, p_pago: pago.id, p_original: pago.uuid_rep, p_revision: revision,
  });
  return !vigente.error && vigente.data === true;
}

async function obtenerPago({ db, sdk, id, org }: Entrada) {
    const { data: p, error } = await db.from("pagos_factura")
      .select("id,organization_id,factura_id,updated_at,uuid_rep,facturapi_rep_id,rep_xml_backup_path,fecha_pago,forma_pago,moneda,monto,monto_aplicado_factura,tipo_cambio,ambiente")
      .eq("id", id).eq("organization_id", org).eq("ambiente", sdk.ambiente).eq("estado_rep", "Timbrado")
      .eq("rep_cancellation_status", "none").is("rep_cancelado_en", null).is("deleted_at", null).single();
    if (error || !p || !sdk.facturapiOrgId || !p.uuid_rep || !/^[a-zA-Z0-9_-]+$/.test(p.facturapi_rep_id)
      || p.rep_xml_backup_path?.toLowerCase() !== (org + "/rep/" + p.uuid_rep + ".xml").toLowerCase()) {
      return null;
    }
    return p as Cobro;
}

type Factura = Parameters<typeof prepararSustitucion>[1];
type Reserva = Intento & { propuesta_mcp?: string | null; fiscal?: unknown };
function usaFiscal(s: Solicitud, p: Cobro, f: Factura, actual: Reserva | null) {
  const v2 = aplicaFiscal(p, f) && (!actual || actual.fiscal != null);
  if (s.soporte !== undefined && (!v2 || s.propuestaMcp !== undefined || actual ||
    !["vista", "timbrar"].includes(s.sustitucion ?? ""))) throw new Error("revision_obsoleta");
  return v2;
}

async function cotejarFuentes({ db, s }: Entrada, emisor: string, p: Cobro, f: Factura, actual: Reserva | null) {
  const descargar = async (ruta: string) => (await db.storage.from("facturas").download(ruta)).data;
  if (!usaFiscal(s, p, f, actual)) {
    const respaldo = await descargar(p.rep_xml_backup_path);
    if (!respaldo) throw new Error("REP_XML");
    const xml = await respaldo.text();
    const propuesta = prepararSustitucion(p, f, xml, emisor);
    return { propuesta, revision: await revisionSustitucion(p, emisor, propuesta), fiscal: undefined, xml, descargar };
  }
  const fuente = await db.rpc("rep_fuente_fiscal", { p_org: p.organization_id, p_pago: p.id, p_original: p.uuid_rep });
  if (fuente.error || !fuente.data || fuente.data.pago?.updated_at !== p.updated_at ||
    fuente.data.factura?.uuid_fiscal !== f.uuid_fiscal || fuente.data.emisor !== emisor) throw new Error("REP_ORIGEN");
  return calcularFiscalRep(p, f, emisor, fuente.data, { descargar, intento: actual?.fiscal, soporte: s.soporte });
}

function responderBloqueo(error: unknown, { s, json }: Entrada) {
  const diagnostico = error instanceof Error && ["vista", "consultar"].includes(s.sustitucion ?? "")
    ? diagnosticoRep(error.message, error) : undefined;
  if (s.sustitucion === "vista" && !s.propuestaMcp && error instanceof Error && error.message === "REP_TASA") {
    return json({ error: "REP_TASA", message: mensajeFiscalRep(error.message), diagnostico }, 409);
  }
  return json({ error: "sustitucion_rep", message: errorSustitucion(error, s), diagnostico }, 409);
}

export async function sustituirRep(entrada: Entrada) {
  const { db, sdk, actor, id, org, s, json } = entrada;
  const detener = (message: string) => json({ error: "sustitucion_rep", message }, 409);
  try {
    const p = await obtenerPago(entrada);
    if (!p || !sdk.facturapiOrgId) return detener("Revisa la vigencia, el ambiente y el XML original del REP.");
    const { data: f } = await db.from("facturas").select("uuid_fiscal,moneda,rfc_cliente,cliente_id,evaluacion_fiscal,factura_xml_backup_path")
      .eq("organization_id", org).eq("id", p.factura_id).eq("metodo_pago", "PPD").eq("ambiente", p.ambiente)
      .in("estado", ["Emitida", "Pagada", "Vencida", "Parcialmente pagada"]).is("deleted_at", null).single();
    if (!f || f.evaluacion_fiscal != null) return detener("El perfil fiscal de esta factura requiere revisión de Contabilidad.");
    const actual = await db.from(tabla).select(columnas).eq("organization_id", org).eq("pago_id", id)
      .eq("original", p.uuid_rep).neq("fase", "sin_timbre").maybeSingle();
    if (actual.error) return detener("No pudimos consultar el historial. Actualiza antes de continuar.");
    const datos = await cotejarFuentes(entrada, sdk.facturapiOrgId, p, f, actual.data);
    const { propuesta, revision, fiscal } = datos;
    if (s.propuestaMcp !== undefined && !await validarPropuestaMcp(db, p, revision, s.propuestaMcp, actual.data)) {
      return detener("Propuesta vencida o modificada. Vuelve a revisar el cobro desde LibreCarga.");
    }
    const cotejo = revisionPendiente();
    const vista = await pasoSustitucion(s, { revision, propuesta, intento: actual.data,
      ...persistencia(db, p, actor, revision, { solicitud: s.propuestaMcp, fiscal }),
      ...proveedor(entrada, p, propuesta, sdk.facturapiOrgId, cotejo) });
    // La consulta usa el perfil cotejado contra el XML del REP. No forma parte
    // de la revisión fiscal ni se ejecuta al timbrar, cancelar o recuperar un intento.
    const { perfil } = propuesta.esperado;
    const [vigenciaSat, comparativoMxn] = await Promise.all([
      s.sustitucion === "vista" ? consultarVigenciaRep({ original: vista.original, ambiente: perfil.ambiente,
        emisor: perfil.emisor.rfc, receptor: perfil.receptor.rfc }) : undefined,
      vista.fase === "preparada" && "xml" in datos
        ? compararMxn({ ...datos, org, sdk, ruta: f.factura_xml_backup_path }) : undefined,
    ]);
    const diagnostico = vista.fase === "bloqueada" ? diagnosticoRep("REP_BANCO")
      : vista.fase === "coincide" ? diagnosticoRep("REP_COINCIDE")
      : vista.fase === "preparada" ? undefined : diagnosticoSeguimiento(vista.fase, true);
    return json({ ...vista, vigenciaSat, comparativoMxn, diagnostico, pendiente: vista.fase === "emitiendo" ? cotejo.aviso : undefined });
  } catch (error) {
    return responderBloqueo(error, entrada);
  }
}
