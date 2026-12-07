/**
 * verificar-uuid-sat — Consulta el estatus de un CFDI en el servicio público del SAT.
 *
 * Entrada:
 *   { factura_id: string, tipo?: "cxp" | "cxc" }
 *     - "cxp" (default): factura recibida de proveedor (`proveedor_facturas`)
 *     - "cxc" (α.1):     factura emitida al cliente (`facturas`)
 * Salida: { estatus: "Vigente"|"Cancelado"|"No Encontrado"|"Error", raw?: string }
 *
 * Consulta al Web Service público del SAT:
 *   https://consultaqr.facturaelectronica.sat.gob.mx/ConsultaCFDIService.svc
 *
 * El expression es: ?re={RFC_EMISOR}&rr={RFC_RECEPTOR}&tt={TOTAL}&id={UUID}
 * v13.195.0
 */
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";
import { buildCors, handlePreflightStrict } from "../_shared/cors.ts";
import { wrapEdgeHandler, captureEdgeException } from "../_shared/sentry.ts";
import { jsonResponse as _jsonResponse } from "../_shared/response.ts";
import { authorizeOrgRole, ROLES_VERIFICACION_SAT } from "../_shared/auth.ts";
import {
  buildSoapEnvelope,
  esExpresionInvalida,
  variantesAIntentar,
  type AmpersandVariant,
} from "./expresion.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SAT_ENDPOINT = "https://consultaqr.facturaelectronica.sat.gob.mx/ConsultaCFDIService.svc";

/**
 * R4EF-04: mismo tope que `_shared/satConsulta.ts` (EF-05, 12 s). Sin él, un
 * socket colgado del SAT consumía el wall-clock de la edge (~150 s).
 */
const SAT_FETCH_TIMEOUT_MS = 12_000;

/**
 * R4EF-04: timeout del SAT ⇒ 504 dedicado; el resto de errores de red ⇒ 502.
 */
function respuestaErrorSat(cors: Record<string, string>, e: unknown): Response {
  const esTimeout = e instanceof DOMException &&
    (e.name === "TimeoutError" || e.name === "AbortError");
  if (esTimeout) {
    return json(cors, { error: "sat_timeout", timeout_ms: SAT_FETCH_TIMEOUT_MS }, 504);
  }
  // Ola 14 · R5EF-03: el detalle de red va al log interno; al cliente sólo el
  // código genérico (política R4EF-01/mensajeSeguro).
  console.error("verificar-uuid-sat sat_unreachable:", (e as Error)?.message ?? e);
  return json(cors, {
    error: "sat_unreachable",
    message: "LC_SAT_NO_DISPONIBLE: No se pudo contactar al SAT. Intenta de nuevo en unos minutos.",
  }, 502);
}

// Alias local con firma (cors, body, status) para conservar los callsites de este handler.
const json = (cors: Record<string, string>, body: unknown, status = 200): Response =>
  _jsonResponse(body, status, cors);

/**
 * v13.320.62 — el regex anterior (`<[a-z]:?Estado>`) exigía un prefijo de
 * namespace de exactamente una letra: `<Estado>` o `<ns1:Estado>` no
 * matcheaban y el resultado caía en "Error" sin razón real.
 */
function parseSatResponse(xml: string): { estado: string; codigo: string } {
  const estado = /<(?:[\w.-]+:)?Estado>([^<]*)</i.exec(xml)?.[1] ?? "";
  const codigo = /<(?:[\w.-]+:)?CodigoEstatus>([^<]*)</i.exec(xml)?.[1] ?? "";
  return { estado: estado.trim(), codigo: codigo.trim() };
}

type EstatusSat = "Vigente" | "Cancelado" | "No Encontrado" | "No verificable" | "Error";

function mapEstatus(estado: string, codigo: string): EstatusSat {
  const e = estado.toLowerCase();
  if (e.includes("vigente")) return "Vigente";
  if (e.includes("cancelado")) return "Cancelado";
  if (esExpresionInvalida(codigo, estado)) return "No verificable";
  if (codigo.includes("N - 202") || /no.*encontrad/i.test(estado)) return "No Encontrado";
  return "Error";
}

interface ResultadoSat {
  estatus: EstatusSat;
  raw: string;
}

async function consultarSatVariante(
  datos: { rfcEmisor: string; rfcReceptor: string; total: number; uuid: string },
  variant: AmpersandVariant,
): Promise<ResultadoSat> {
  const envelope = buildSoapEnvelope(datos, variant);
  const res = await fetch(SAT_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "text/xml; charset=utf-8",
      "SOAPAction": "http://tempuri.org/IConsultaCFDIService/Consulta",
    },
    body: envelope,
    // R4EF-04: AbortSignal.timeout, consistente con el resto de fetches al SAT.
    signal: AbortSignal.timeout(SAT_FETCH_TIMEOUT_MS),
  });
  const xml = await res.text();
  if (!res.ok) return { estatus: "Error", raw: xml.slice(0, 500) };
  const { estado, codigo } = parseSatResponse(xml);
  return { estatus: mapEstatus(estado, codigo), raw: `${codigo} | ${estado}` };
}

/**
 * v13.322.17 — Cuando algún RFC trae `&` (ej. `AL&0807074L5`) el SAT parte la
 * expresión en el separador equivocado y devuelve 601. Reintentamos con otras
 * codificaciones del ampersand y nos quedamos con la primera respuesta útil.
 */
async function consultarSat(rfcEmisor: string, rfcReceptor: string, total: number, uuid: string) {
  const datos = { rfcEmisor, rfcReceptor, total, uuid };
  const variantes = variantesAIntentar(rfcEmisor, rfcReceptor);
  let ultimo: ResultadoSat = { estatus: "Error", raw: "" };
  for (const variant of variantes) {
    ultimo = await consultarSatVariante(datos, variant);
    if (ultimo.estatus !== "No verificable") return ultimo;
  }
  return ultimo;
}


/**
 * v13.320.62 — Defensa contra datos históricos: RFCs importados de CFDI antes
 * del fix del parser quedaron con entidades XML (`AL&amp;0807074L5`).
 * Normalizamos aquí también para no depender solo del backfill.
 */
function decodeSafeCodePoint(rawMatch: string, cp: number): string {
  if (!Number.isInteger(cp) || cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
    return rawMatch;
  }
  return String.fromCodePoint(cp);
}

function normalizarRfc(raw: string | null | undefined): string {
  return (raw ?? "")
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => decodeSafeCodePoint(m, parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d) => decodeSafeCodePoint(m, parseInt(d, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .trim()
    .toUpperCase();
}

type Tipo = "cxp" | "cxc" | "cxp_nc";

interface CfdiParaVerificar {
  uuid_fiscal: string | null;
  rfc_emisor: string;
  rfc_receptor: string;
  total: number;
  organization_id: string | null;
}

async function fetchOrgRfc(admin: SupabaseClient, orgId: string | null): Promise<string> {
  if (!orgId) return "";
  const { data } = await admin.from("organizations").select("rfc").eq("id", orgId).maybeSingle();
  return normalizarRfc((data as { rfc?: string } | null)?.rfc);
}

function toCfdiParaVerificar(
  uuid_fiscal: string | null,
  rfcEmisor: string,
  rfcReceptor: string,
  total: number,
  organization_id: string | null,
): CfdiParaVerificar {
  return { uuid_fiscal, rfc_emisor: rfcEmisor, rfc_receptor: rfcReceptor, total, organization_id };
}

async function loadFacturaCxp(admin: SupabaseClient, facturaId: string): Promise<{ data: CfdiParaVerificar | null; error: unknown }> {
  const { data, error } = await admin
    .from("proveedor_facturas")
    .select("id, uuid_fiscal, rfc_proveedor, total, organization_id")
    .eq("id", facturaId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error || !data) return { data: null, error };
  const row = data as { uuid_fiscal: string | null; rfc_proveedor: string | null; total: number; organization_id: string | null };
  return {
    data: toCfdiParaVerificar(row.uuid_fiscal, normalizarRfc(row.rfc_proveedor), await fetchOrgRfc(admin, row.organization_id), Number(row.total ?? 0), row.organization_id),
    error: null,
  };
}

async function loadFacturaCxc(admin: SupabaseClient, facturaId: string): Promise<{ data: CfdiParaVerificar | null; error: unknown }> {
  // α.1 — CFDI emitido: emisor = org, receptor = cliente (por rfc_cliente).
  const { data, error } = await admin
    .from("facturas")
    .select("id, uuid_fiscal, rfc_cliente, total, organization_id")
    .eq("id", facturaId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error || !data) return { data: null, error };
  const row = data as { uuid_fiscal: string | null; rfc_cliente: string | null; total: number; organization_id: string | null };
  return {
    data: toCfdiParaVerificar(row.uuid_fiscal, await fetchOrgRfc(admin, row.organization_id), normalizarRfc(row.rfc_cliente), Number(row.total ?? 0), row.organization_id),
    error: null,
  };
}

async function loadNotaCreditoCxp(admin: SupabaseClient, ncId: string): Promise<{ data: CfdiParaVerificar | null; error: unknown }> {
  const { data, error } = await admin
    .from("proveedor_notas_credito")
    .select("id, uuid_fiscal, monto, organization_id, proveedor_factura_id, proveedor_facturas:proveedor_factura_id (rfc_proveedor)")
    .eq("id", ncId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error || !data) return { data: null, error };
  const row = data as {
    uuid_fiscal: string | null;
    monto: number;
    organization_id: string | null;
    proveedor_facturas?: { rfc_proveedor?: string | null } | null;
  };
  return {
    data: toCfdiParaVerificar(row.uuid_fiscal, normalizarRfc(row.proveedor_facturas?.rfc_proveedor), await fetchOrgRfc(admin, row.organization_id), Number(row.monto ?? 0), row.organization_id),
    error: null,
  };
}

async function authenticate(req: Request, cors: Record<string, string>) {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return { error: json(cors, { error: "unauthorized" }, 401) };
  const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return { error: json(cors, { error: "unauthorized" }, 401) };
  return { user: data.user };
}

function parseTipo(raw?: string): Tipo {
  if (raw === "cxc") return "cxc";
  if (raw === "cxp_nc") return "cxp_nc";
  return "cxp";
}

async function parseBody(req: Request, cors: Record<string, string>): Promise<{ id?: string; tipo?: Tipo; error?: Response }> {
  let body: { factura_id?: string; nc_id?: string; tipo?: string };
  try { body = await req.json(); } catch { return { error: json(cors, { error: "invalid_json" }, 400) }; }
  if (body.nc_id && body.tipo === "cxp_nc") return { id: body.nc_id, tipo: "cxp_nc" };
  if (!body.factura_id) return { error: json(cors, { error: "factura_id_required" }, 400) };
  const tipo: Tipo = parseTipo(body.tipo);
  return { id: body.factura_id, tipo };
}

async function processVerification(
  cors: Record<string, string>,
  userId: string,
  id: string,
  tipo: Tipo,
): Promise<Response> {
  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  let fact: CfdiParaVerificar | null = null;
  let fErr: unknown = null;
  if (tipo === "cxc") {
    ({ data: fact, error: fErr } = await loadFacturaCxc(admin, id));
  } else if (tipo === "cxp_nc") {
    ({ data: fact, error: fErr } = await loadNotaCreditoCxp(admin, id));
  } else {
    ({ data: fact, error: fErr } = await loadFacturaCxp(admin, id));
  }

  if (fErr || !fact) return json(cors, { error: "factura_not_found" }, 404);
  if (!fact.organization_id) return json(cors, { error: "factura_sin_organizacion" }, 422);
  const allowed = await authorizeOrgRole(admin, userId, fact.organization_id, ROLES_VERIFICACION_SAT);
  // Uniform 404 avoids a cross-tenant UUID existence oracle (403 vs 404).
  if (!allowed) return json(cors, { error: "factura_not_found" }, 404);
  if (!fact.uuid_fiscal) return json(cors, { error: "uuid_fiscal_missing" }, 422);
  if (!fact.rfc_emisor) return json(cors, { error: "rfc_emisor_missing" }, 422);
  if (!fact.rfc_receptor) return json(cors, { error: "rfc_receptor_missing" }, 422);

  let result: { estatus: string; raw: string };
  try {
    result = await consultarSat(
      fact.rfc_emisor,
      fact.rfc_receptor,
      fact.total,
      fact.uuid_fiscal.trim().toUpperCase(),
    );
  } catch (e) {
    await captureEdgeException(e, { fn: "verificar-uuid-sat", extra: { id, tipo } });
    return respuestaErrorSat(cors, e);
  }

  const targetTable = tipo === "cxc" ? "facturas" : tipo === "cxp_nc" ? "proveedor_notas_credito" : "proveedor_facturas";
  const { error: uErr } = await admin
    .from(targetTable)
    .update({
      uuid_verificado: result.estatus === "Vigente",
      uuid_estatus_sat: result.estatus,
      uuid_verificado_fecha: new Date().toISOString(),
    })
    .eq("id", id);
  if (uErr) return json(cors, { error: "update_failed" }, 500);

  return json(cors, { estatus: result.estatus, raw: result.raw });
}

Deno.serve(wrapEdgeHandler("verificar-uuid-sat", async (req) => {
  const preflight = handlePreflightStrict(req);
  if (preflight) return preflight;
  const cors = buildCors(req);
  if (req.method !== "POST") return json(cors, { error: "method_not_allowed" }, 405);

  const auth = await authenticate(req, cors);
  if (auth.error) return auth.error;

  const parsed = await parseBody(req, cors);
  if (parsed.error) return parsed.error;

  return processVerification(cors, auth.user!.id, parsed.id!, parsed.tipo!);
}));
