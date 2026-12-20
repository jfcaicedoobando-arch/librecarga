/**
 * facturapi-descargar-zip — Genera y descarga el paquete ZIP mensual de CFDI
 * de la organización usando los métodos `invoices.*ZipRequest` del SDK
 * oficial de FacturApi (v4.20.0).
 *
 * Flujo del PAC (asíncrono):
 *   1. createZipRequest({ year, month, issuer_type, invoice_types })
 *   2. Poll retrieveZipRequest(id) hasta status === "finished" (máx. ~36 s)
 *   3. downloadZipRequest(id) → binario ZIP con PDF+XML de cada CFDI
 *
 * Entrada (POST): { organization_id: string, year: number, month: number }
 * Salida: binario application/zip con Content-Disposition `cfdis-YYYY-MM.zip`.
 *
 * Pensado para el cierre contable: el contador descarga el mes completo en un
 * clic en vez de bajar factura por factura. Incluye facturas de ingreso (I),
 * notas de crédito (E) y REPs (P) emitidos en el mes.
 *
 * Multi-tenant (v13.136.0): la API key se resuelve por org vía
 * `getFacturapiClient`; NUNCA fetch directo a facturapi.io (guardrail
 * SDK-only) ni `FACTURAPI_KEY` global.
 */
import { buildCors, handlePreflightStrict } from "../_shared/cors.ts";
import { wrapEdgeHandler } from "../_shared/sentry.ts";
import { authenticateOrRespond, authorizeOrgRole, ROLES_CONSULTA_FISCAL } from "../_shared/auth.ts";
import {
  describeFacturapiError,
  extractFacturapiMessage,
  FacturapiTimeoutError,
  getFacturapiClient,
  withFacturapiTimeout,
} from "../_shared/facturapiClient.ts";
import { exigirInvoices } from "../_shared/facturapiSdk.ts";
import { makeJson } from "../_shared/response.ts";
import { esUuid } from "../_shared/uuid.ts";

/** Presupuesto total de espera a que el PAC ensamble el ZIP (~36 s). */
const POLL_MAX_INTENTOS = 18;
const POLL_INTERVALO_MS = 2_000;

interface ReqBody {
  organization_id?: string;
  year?: number;
  month?: number;
  formato?: "url" | "binario";
}

interface ZipRequest {
  id: string;
  status?: string;
  is_current?: boolean;
}

interface SignedZipUrl {
  url?: string;
  expires_at?: string | Date;
  content_type?: string;
  filename?: string;
}

interface InvoicesZipApi {
  createZipRequest(data: {
    year: number;
    month: number;
    issuer_type: "issuing";
    invoice_types: string[];
  }): Promise<ZipRequest>;
  retrieveZipRequest(id: string): Promise<ZipRequest>;
  downloadZipRequest(id: string): Promise<unknown>;
  downloadZipRequestUrl?(id: string): Promise<SignedZipUrl>;
}

type ZipResult =
  | { error: { error: string; message?: string; estado?: string }; status: number }
  | { kind: "url"; url: string; filename: string; expires_at: string | Date | null }
  | { kind: "binario"; bytes: ArrayBuffer };

function esperar(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Normaliza la descarga del SDK (Blob en Deno) a ArrayBuffer. */
async function aArrayBuffer(data: unknown): Promise<ArrayBuffer> {
  if (data instanceof Blob) return await data.arrayBuffer();
  if (data instanceof Uint8Array) {
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  }
  if (data && typeof (data as ReadableStream).getReader === "function") {
    return await new Response(data as ReadableStream).arrayBuffer();
  }
  throw new Error("zip_formato_desconocido");
}

/** Valida el periodo solicitado. Devuelve el error de captura o el periodo listo. */
function validarPeriodo(
  body: ReqBody,
): { error: { error: string; message?: string }; status: number } | { year: number; month: number } {
  const year = Number(body.year);
  const month = Number(body.month);
  if (!body.organization_id) return { error: { error: "organization_id_required" }, status: 400 };
  if (!esUuid(body.organization_id)) return { error: { error: "organization_id_invalido" }, status: 400 };
  if (!Number.isInteger(year) || year < 2020 || year > 2100) {
    return { error: { error: "year_invalido", message: "year debe estar entre 2020 y 2100" }, status: 400 };
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return { error: { error: "month_invalido", message: "month debe estar entre 1 y 12" }, status: 400 };
  }
  return { year, month };
}

async function solicitarZip(
  invoices: InvoicesZipApi,
  payload: { year: number; month: number; issuer_type: "issuing"; invoice_types: string[] },
): Promise<ZipRequest | { error: { error: string; message: string }; status: number }> {
  let solicitud = await withFacturapiTimeout("createZipRequest", invoices.createZipRequest(payload));
  if (!solicitud?.id) {
    return {
      error: { error: "zip_sin_id", message: "FacturApi no devolvió el identificador de la solicitud ZIP." },
      status: 502,
    };
  }
  // Si un ZIP terminado del mes actual quedó obsoleto por nuevos CFDI, pedir regeneración.
  if (solicitud.status === "finished" && solicitud.is_current === false) {
    solicitud = await withFacturapiTimeout("createZipRequest", invoices.createZipRequest(payload));
    if (!solicitud?.id) {
      return {
        error: { error: "zip_sin_id", message: "FacturApi no devolvió el identificador de la solicitud ZIP." },
        status: 502,
      };
    }
  }
  return solicitud;
}

async function esperarZipListo(
  invoices: InvoicesZipApi,
  solicitud: ZipRequest,
): Promise<{ ok: true } | { error: { error: string; message: string; estado: string }; status: number }> {
  let estado = solicitud.status ?? "pending";
  for (let intento = 0; intento < POLL_MAX_INTENTOS && estado !== "finished" && estado !== "failed"; intento++) {
    await esperar(POLL_INTERVALO_MS);
    const actual = await withFacturapiTimeout("retrieveZipRequest", invoices.retrieveZipRequest(solicitud.id));
    estado = actual.status ?? estado;
    if (estado === "failed") break;
  }
  if (estado === "failed") {
    return {
      error: {
        error: "zip_failed",
        message: "FacturApi no pudo generar el paquete ZIP del mes. Intenta nuevamente.",
        estado,
      },
      status: 502,
    };
  }
  if (estado !== "finished") {
    return {
      error: {
        error: "zip_no_listo",
        message: "FacturApi sigue generando el paquete. Espera un minuto y vuelve a intentar.",
        estado,
      },
      status: 409,
    };
  }
  return { ok: true };
}

async function obtenerResultadoZip(
  invoices: InvoicesZipApi,
  solicitudId: string,
  year: number,
  month: number,
  formato: "url" | "binario",
): Promise<ZipResult> {
  const defaultFilename = `cfdis-${year}-${String(month).padStart(2, "0")}.zip`;
  if (formato === "url" && typeof invoices.downloadZipRequestUrl === "function") {
    const signed = await withFacturapiTimeout(
      "downloadZipRequestUrl",
      invoices.downloadZipRequestUrl(solicitudId),
    );
    if (signed?.url) {
      return {
        kind: "url",
        url: signed.url,
        filename: signed.filename || defaultFilename,
        expires_at: signed.expires_at ?? null,
      };
    }
  }
  const binario = await withFacturapiTimeout("downloadZipRequest", invoices.downloadZipRequest(solicitudId));
  return { kind: "binario", bytes: await aArrayBuffer(binario) };
}

/**
 * Solicita el ZIP al PAC, espera a que termine de ensamblarlo y devuelve los
 * bytes o la URL firmada. Separado del handler para mantener la complejidad
 * acotada (EF-lint).
 */
async function generarZip(
  invoices: InvoicesZipApi,
  year: number,
  month: number,
  formato: "url" | "binario",
): Promise<ZipResult> {
  const payload = { year, month, issuer_type: "issuing" as const, invoice_types: ["I", "E", "P"] };
  const solicitud = await solicitarZip(invoices, payload);
  if ("error" in solicitud) return solicitud;
  const espera = await esperarZipListo(invoices, solicitud);
  if ("error" in espera) return espera;
  return await obtenerResultadoZip(invoices, solicitud.id, year, month, formato);
}

function parseBodyObject(rawBody: unknown): ReqBody {
  return rawBody && typeof rawBody === "object" && !Array.isArray(rawBody) ? rawBody as ReqBody : {};
}

function inicializarInvoicesZip(client: unknown, json: ReturnType<typeof makeJson>): InvoicesZipApi | Response {
  try {
    return exigirInvoices(client, "createZipRequest", "retrieveZipRequest", "downloadZipRequest");
  } catch (err) {
    console.error("[facturapi-descargar-zip] SDK inválido:", err instanceof Error ? err.message : err);
    return json({ error: "facturapi_sdk_error", message: "No se pudo inicializar la descarga ZIP en FacturApi." }, 502);
  }
}

Deno.serve(wrapEdgeHandler("facturapi-descargar-zip", async (req) => {
  // EF-10: endpoints con JWT usan CORS de whitelist (guía _shared/cors.ts).
  const preflight = handlePreflightStrict(req);
  if (preflight) return preflight;
  const json = makeJson(req);
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const auth = await authenticateOrRespond(req, json);
  if (auth instanceof Response) return auth;
  const adminClient = auth.adminClient;

  const body = parseBodyObject(await req.json().catch(() => null));
  const periodo = validarPeriodo(body);
  if ("error" in periodo) return json(periodo.error, periodo.status);

  // La descarga mensual es un paquete contable: se limita a roles de consulta
  // fiscal (admin/contador/tesorería/cobranza), no a operativos.
  const orgId = body.organization_id as string;
  if (!(await authorizeOrgRole(adminClient, auth.userId, orgId, ROLES_CONSULTA_FISCAL))) {
    return json({ error: "forbidden" }, 403);
  }

  const formato: "url" | "binario" = body.formato === "url" ? "url" : "binario";

  // La llave se resuelve con cliente SERVICE_ROLE (sin el JWT del usuario):
  // RLS de `facturapi_credenciales` sólo permite leer a admin/contador. La
  // autorización del usuario ya se validó arriba.
  const resolved = await getFacturapiClient(
    adminClient,
    orgId,
  );
  if (!resolved.ok) {
    return json({ error: resolved.data.error, message: resolved.data.message }, resolved.data.status);
  }
  if (resolved.data.ambiente !== "live") {
    return json({
      error: "zip_requiere_live",
      message: "La descarga de ZIP mensual sólo está disponible en ambiente Producción (Live).",
    }, 412);
  }

  const invoices = inicializarInvoicesZip(resolved.data.client, json);
  if (invoices instanceof Response) return invoices;

  try {
    const zip = await generarZip(invoices, periodo.year, periodo.month, formato);
    if ("error" in zip) return json(zip.error, zip.status);
    if (zip.kind === "url") {
      return json({
        ok: true,
        url: zip.url,
        filename: zip.filename,
        expires_at: zip.expires_at,
      }, 200);
    }

    const mm = String(periodo.month).padStart(2, "0");
    return new Response(zip.bytes, {
      status: 200,
      headers: {
        ...buildCors(req),
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="cfdis-${periodo.year}-${mm}.zip"`,
        "Access-Control-Expose-Headers": "Content-Disposition",
        "Cache-Control": "private, max-age=0, no-store",
      },
    });
  } catch (err) {
    if (err instanceof FacturapiTimeoutError) {
      return json({ error: "timeout", message: err.message }, 504);
    }
    const { status, detail } = describeFacturapiError(err);
    return json({
      error: "facturapi_error",
      status,
      detail,
      message: extractFacturapiMessage(detail, status),
    }, 502);
  }
}));
