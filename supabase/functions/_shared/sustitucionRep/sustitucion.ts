import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import type { FacturapiClientResolved } from "../facturapiClient.ts";
import { prepararSustitucion, revisionSustitucion, type Cobro } from "../documentoSustituto.ts";
import { aplicaFiscal, calcularFiscalRep, mensajeFiscalRep } from "../fuenteFiscalRep.ts";
import { diagnosticoRep, diagnosticoSeguimiento } from "../diagnosticoRep.ts";
import { consultarVigenciaRep, noCancelableSinTramite, originalCancelable, type VigenciaRep } from "../vigenciaRep.ts";
import { compararMxn } from "./comparativoMxn.ts";
import { revisionPendiente } from "./revisionPendiente.ts";
import { pasoSustitucion, type Intento, type Solicitud } from "./pasosSustitucion.ts";
import { proveedor } from "./proveedor.ts";

const tabla = "sustituciones_rep";
const columnas = "id,fase,revision,sustituto,proveedor_nuevo,propuesta_mcp,fiscal,respaldo_nuevo,timbrado,solicitado";
type Json = (body: unknown, status?: number) => Response;

function persistencia(db: SupabaseClient, pago: Cobro, actor: string, revision: string,
  { solicitud, fiscal, viaMcp }: { solicitud?: string; fiscal?: unknown; viaMcp?: boolean }) {
  return {
    async reservar(): Promise<Intento> {
      const { data, error } = await db.from(tabla).insert({ pago_id: pago.id,
        organization_id: pago.organization_id, version_pago: pago.updated_at, actor, revision, fiscal,
        ...(solicitud ? { propuesta_mcp: solicitud } : {}),
        ...(viaMcp && { timbrado_via_mcp: true }),
        original: pago.uuid_rep, proveedor_original: pago.facturapi_rep_id, respaldo_original: pago.rep_xml_backup_path,
      }).select(columnas).single();
      if (error || !data) throw new Error("reserva");
      return data;
    },
    async avanzar(i: Intento, fase: Intento["fase"], campos?: Record<string, unknown>): Promise<Intento> {
      const { data, error } = await db.from(tabla).update({ ...campos, fase,
        ...(fase === "cancelando" ? { cancela: actor, ...(viaMcp && { cancelacion_via_mcp: true }) } : {}) })
        .eq("id", i.id).eq("pago_id", pago.id).eq("organization_id", pago.organization_id)
        .eq("original", pago.uuid_rep).eq("revision", revision).eq("fase", i.fase).select(columnas).single();
      if (error || !data) throw new Error("transicion");
      return data;
    },
  };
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
  // Exclusivo del adaptador fiscal en el servidor. El cuerpo HTTP no controla este campo.
  viaMcp?: boolean;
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
type Reserva = Intento & { propuesta_mcp?: string | null; fiscal?: unknown;
  respaldo_nuevo: string | null; timbrado: string | null; solicitado: string | null };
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

function responderBloqueo(error: unknown, { s, json, viaMcp }: Entrada) {
  if (viaMcp && error instanceof Error && ["revision_obsoleta", "rep_no_vigente", "reserva"].includes(error.message)) {
    return json({ error: error.message === "rep_no_vigente" ? "MCP_REP_VIGENCIA" : "MCP_REP_VERSION" }, 409);
  }
  const diagnostico = error instanceof Error && ["vista", "consultar"].includes(s.sustitucion ?? "")
    ? diagnosticoRep(error.message, error) : undefined;
  if (s.sustitucion === "vista" && !s.propuestaMcp && error instanceof Error && error.message === "REP_TASA") {
    return json({ error: "REP_TASA", message: mensajeFiscalRep(error.message), diagnostico }, 409);
  }
  return json({ error: "sustitucion_rep", message: errorSustitucion(error, s), diagnostico }, 409);
}

async function vigenciaOriginal(propuesta: ReturnType<typeof prepararSustitucion>) {
  const { perfil } = propuesta.esperado;
  return consultarVigenciaRep({ original: propuesta.vista.original, ambiente: perfil.ambiente,
    emisor: perfil.emisor.rfc, receptor: perfil.receptor.rfc });
}

type Fuentes = Awaited<ReturnType<typeof cotejarFuentes>>;

// SAT, Preguntas frecuentes de cancelación, escenario 1, ejemplo 1 (p. 6).
// La relación 04 ya cotejada en confirmarXml puede volver «No cancelable» al original.
// Sólo se admite el motivo 01 contra ese mismo sustituto, nunca para iniciar otro timbrado.
function cancelacionPorSustitucion(sat: VigenciaRep, p: Cobro, i: Reserva | null, datos: Fuentes) {
  const { original } = datos.propuesta.vista;
  return noCancelableSinTramite(sat, original) &&
    i?.fase === "emitido" && i.revision === datos.revision && i.solicitado === null && !!i.timbrado &&
    !!i.proveedor_nuevo && i.proveedor_nuevo !== p.facturapi_rep_id &&
    !!i.sustituto && i.sustituto.toUpperCase() !== original &&
    i.respaldo_nuevo?.toLowerCase() === (p.organization_id + "/rep/" + i.sustituto + ".xml").toLowerCase();
}

function normalizarSustituto(s: Solicitud, actual: Reserva | null) {
  // El UUID Postgres puede ser minúsculo aunque el XML lo exprese en mayúsculas.
  if (actual?.sustituto && s.sustituto?.toLowerCase() === actual.sustituto.toLowerCase()) {
    return { ...s, sustituto: actual.sustituto };
  }
  return s;
}

async function instruccion({ viaMcp, s }: Entrada, p: Cobro, actual: Reserva | null, datos: Fuentes) {
  if (viaMcp && (!s.propuestaMcp || s.revision !== datos.revision || s.original !== datos.propuesta.vista.original)) {
    throw new Error("revision_obsoleta");
  }
  const cancelar = s.sustitucion === "cancelar";
  if (!cancelar && !(viaMcp && s.sustitucion === "timbrar")) return s;
  if (p.ambiente === "live") {
    const sat = await vigenciaOriginal(datos.propuesta);
    if (!originalCancelable(sat) && !(cancelar && cancelacionPorSustitucion(sat, p, actual, datos))) {
      throw new Error("rep_no_vigente");
    }
  }
  return cancelar ? normalizarSustituto(s, actual) : s;
}

function diagnosticar(fase: string) {
  if (fase === "bloqueada") return diagnosticoRep("REP_BANCO");
  if (fase === "coincide") return diagnosticoRep("REP_COINCIDE");
  if (fase !== "preparada") return diagnosticoSeguimiento(fase, true);
}

function consultarSat({ s, viaMcp }: Entrada, fase: string) {
  return s.sustitucion === "vista" || (s.sustitucion === "consultar" && (viaMcp || fase === "emitido" || fase === "cancelando"));
}

export async function sustituirRep(entrada: Entrada) {
  const { db, sdk, actor, id, org, s, json } = entrada;
  const detener = (message: string) => json({ error: entrada.viaMcp ? "MCP_REP_VERSION" : "sustitucion_rep", message }, 409);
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
    const paso = await instruccion(entrada, p, actual.data, datos);
    const cotejo = revisionPendiente();
    const vista = await pasoSustitucion(paso, { revision, propuesta, intento: actual.data,
      ...persistencia(db, p, actor, revision, { solicitud: s.propuestaMcp, fiscal, viaMcp: entrada.viaMcp }),
      ...proveedor(entrada, p, propuesta, sdk.facturapiOrgId, cotejo) });
    // Un seguimiento conserva la hora y la fuente del estado del original.
    // Ninguna lectura SAT sustituye el acuse validado del proveedor.
    const [vigenciaSat, comparativoMxn] = await Promise.all([
      consultarSat(entrada, vista.fase)
        ? vigenciaOriginal(propuesta) : undefined,
      vista.fase === "preparada" && "xml" in datos
        ? compararMxn({ ...datos, org, sdk, ruta: f.factura_xml_backup_path }) : undefined,
    ]);
    const diagnostico = diagnosticar(vista.fase);
    const permite01 = vigenciaSat && vista.fase === "emitido" && cancelacionPorSustitucion(vigenciaSat, p, actual.data, datos);
    return json({ ...vista, vigenciaSat, comparativoMxn, diagnostico, ...(permite01 && { cancelacionPorSustitucion: true }),
      pendiente: vista.fase === "emitiendo" ? cotejo.aviso : undefined });
  } catch (error) {
    return responderBloqueo(error, entrada);
  }
}
