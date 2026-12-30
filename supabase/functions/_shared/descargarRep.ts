import type { QueryData, SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import type { AuthContext } from "./auth.ts";
import { esUuid } from "./uuid.ts";
import { obtenerPdfRep, obtenerXmlRep, type DocumentoRep } from "./archivoRep.ts";

export type AccesoRep = Pick<AuthContext, "anonClient" | "adminClient">;
type Selector = { org: string; cuenta: string; uuid: string };
export type PermisoRep = (orgId: string, clienteId: string | null) => Promise<boolean>;

function pagos(db: SupabaseClient) {
  return db.from("pagos_factura")
    .select("id,organization_id,factura_id,ambiente,cuenta_bancaria_id,lote_id,estado_rep,uuid_rep,facturapi_rep_id,rep_xml_backup_path,rep_cancelado_uuid,rep_cancelado_facturapi_id")
    .is("deleted_at", null);
}

type Pago = QueryData<ReturnType<typeof pagos>>[number];

async function facturaPadre(db: SupabaseClient, p: Pago) {
  if (p.ambiente !== "live" && p.ambiente !== "sandbox") throw new Error("REP_AMBIENTE");
  const { data, error } = await db.from("facturas").select("cliente_id,rfc_cliente,uuid_fiscal")
    .eq("organization_id", p.organization_id).eq("id", p.factura_id).eq("ambiente", p.ambiente)
    .is("deleted_at", null).single();
  if (error || !data?.rfc_cliente || !esUuid(data.uuid_fiscal)) throw new Error("REP_FACTURA");
  return data;
}

// Un mismo UUID puede ser el sustituto de una operación y el original de
// la siguiente. Consultar ambos lados evita depender sólo del último canje.
async function historial(db: SupabaseClient, org: string, uuid: string, pago?: string) {
  if (!esUuid(uuid)) throw new Error("REP_UUID");
  let consulta = db.from("sustituciones_rep")
    .select("pago_id,original,sustituto,fase,timbrado,proveedor_original,proveedor_nuevo,respaldo_original,respaldo_nuevo")
    .eq("organization_id", org).in("fase", ["emitido", "cancelando", "rechazada", "finalizada"])
    .or("original.eq." + uuid + ",sustituto.eq." + uuid);
  if (pago) consulta = consulta.eq("pago_id", pago);
  const { data, error } = await consulta.limit(3);
  if (error || !data || data.length > 2) throw new Error("REP_HISTORIAL");
  return data;
}

type Historial = Awaited<ReturnType<typeof historial>>;
type Referencia = Pick<DocumentoRep, "proveedor" | "ruta" | "sustituye">;

function historicos(p: Pago, uuid: string, registros: Historial) {
  const referencias: Referencia[] = [];
  for (const h of registros) {
    if (h.pago_id !== p.id || !h.timbrado || !esUuid(h.original) || !esUuid(h.sustituto)) throw new Error("REP_HISTORIAL");
    if (h.fase !== "finalizada" && (h.original.toUpperCase() !== p.uuid_rep?.toUpperCase()
      || h.proveedor_original !== p.facturapi_rep_id)) throw new Error("REP_ORIGINAL");
    if (h.original.toUpperCase() === uuid) {
      referencias.push({ proveedor: h.proveedor_original, ruta: h.respaldo_original });
    }
    if (h.sustituto.toUpperCase() === uuid) {
      referencias.push({ proveedor: h.proveedor_nuevo, ruta: h.respaldo_nuevo, sustituye: h.original });
    }
  }
  return referencias;
}

function documento(p: Pago, f: Awaited<ReturnType<typeof facturaPadre>>, registros: Historial, uuid: string): DocumentoRep {
  const refs = historicos(p, uuid, registros);
  if (p.uuid_rep?.toUpperCase() === uuid && ["Timbrado", "Cancelado"].includes(p.estado_rep)) {
    refs.push({ proveedor: p.facturapi_rep_id, ruta: p.rep_xml_backup_path });
  }
  if (p.rep_cancelado_uuid?.toUpperCase() === uuid && p.rep_cancelado_facturapi_id) {
    refs.push({ proveedor: p.rep_cancelado_facturapi_id });
  }
  const proveedor = refs[0]?.proveedor;
  if (!proveedor || !/^[a-zA-Z0-9_-]+$/.test(proveedor) || refs.some(r => r.proveedor !== proveedor)) {
    throw new Error("REP_NO_VINCULADO");
  }
  const sustituciones = refs.filter(r => r.sustituye);
  const rutas = new Set(refs.map(r => r.ruta).filter((s): s is string => s != null));
  if (sustituciones.length > 1 || rutas.size > 1) throw new Error("REP_AMBIGUO");
  return {
    org: p.organization_id, uuid, proveedor, ruta: [...rutas][0], sustituye: sustituciones[0]?.sustituye,
    ambiente: p.ambiente, receptor: f.rfc_cliente, factura: f.uuid_fiscal,
  };
}

// El JWT debe leer tanto el pago como su factura y tener permiso de descarga
// antes de consultar la bitácora privada, las credenciales o el respaldo.
export async function descargarRepExacto({ anonClient, adminClient }: AccesoRep, puedeAcceder: PermisoRep,
  solicitud: { pago_id: string; uuid_rep: string; tipo: "xml" | "pdf" }) {
  const uuid = solicitud.uuid_rep.toUpperCase();
  const { data: pago, error } = await pagos(anonClient).eq("id", solicitud.pago_id).single();
  if (error || !pago) throw new Error("REP_PAGO");
  const factura = await facturaPadre(anonClient, pago);
  if (!await puedeAcceder(pago.organization_id, factura.cliente_id)) return null;
  const registros = await historial(adminClient, pago.organization_id, uuid, pago.id);
  const doc = documento(pago, factura, registros, uuid);
  return solicitud.tipo === "xml" ? obtenerXmlRep(adminClient, doc) : obtenerPdfRep(adminClient, doc);
}

async function comprobarCuenta(db: SupabaseClient, p: Pago, { org, cuenta }: Selector) {
  // Mismo alcance que _mcp_documentos. Un pago de lote puede heredar su
  // cuenta, pero si existen ambas referencias deben coincidir.
  if (p.lote_id) {
    const lote = await db.from("pagos_factura_lote").select("id").eq("id", p.lote_id)
      .eq("organization_id", org).eq("cuenta_bancaria_id", cuenta).is("deleted_at", null).single();
    if (lote.error || !lote.data) throw new Error("REP_LOTE");
  }
  if ((!p.lote_id || p.cuenta_bancaria_id != null) && p.cuenta_bancaria_id !== cuenta.toLowerCase()) {
    throw new Error("REP_CUENTA");
  }
}

/** Sólo para el adaptador MCP autenticado. La organización proviene del acceso verificado. */
export async function loadRepXml(db: SupabaseClient, selector: Selector): Promise<string> {
  try {
    const { org, cuenta } = selector;
    if (![org, cuenta, selector.uuid].every(esUuid)) throw new Error("REP_SELECTOR");
    const uuid = selector.uuid.toUpperCase();
    const activa = await db.from("cuentas_bancarias").select("id").eq("id", cuenta)
      .eq("organization_id", org).eq("activa", true).is("deleted_at", null).single();
    if (activa.error || !activa.data) throw new Error("REP_CUENTA");
    const registros = await historial(db, org, uuid);
    const filtro = ["uuid_rep.ilike." + uuid, "rep_cancelado_uuid.ilike." + uuid];
    for (const h of registros) {
      if (!esUuid(h.pago_id)) throw new Error("REP_PAGO");
      filtro.push("id.eq." + h.pago_id);
    }
    const { data: pago, error } = await pagos(db).eq("organization_id", org).eq("ambiente", "live")
      .or(filtro.join(",")).single();
    if (error || !pago) throw new Error("REP_PAGO");
    await comprobarCuenta(db, pago, selector);
    const factura = await facturaPadre(db, pago);
    return await obtenerXmlRep(db, documento(pago, factura, registros, uuid));
  } catch {
    // Nunca propagar un error del proveedor, del parser o de Storage al MCP.
    throw new Error("REP_XML_NO_DISPONIBLE");
  }
}
