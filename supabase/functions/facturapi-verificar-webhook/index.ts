/**
 * facturapi-verificar-webhook — Verificación REMOTA, opt-in y administrativa,
 * de la configuración del webhook de FacturAPI para UN ambiente concreto
 * (sandbox o live).
 *
 * P2-A · FacturAPI 5.0. Se llama a mano desde Configuración → Facturación
 * electrónica; nunca en el camino del timbrado. Compara contra el proveedor:
 * la URL registrada, los eventos suscritos y el estado del webhook, y persiste
 * el diagnóstico en las columnas del ambiente verificado.
 *
 * SEGURIDAD: la respuesta NUNCA incluye la API key ni el secret del webhook;
 * sólo URL, id, eventos y estado. Requiere rol emisor fiscal en la org.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { handlePreflightStrict } from "../_shared/cors.ts";
import { captureEdgeException, wrapEdgeHandler } from "../_shared/sentry.ts";
import { makeJson } from "../_shared/response.ts";
import { esUuid } from "../_shared/uuid.ts";
import { authenticateOrRespond, authorizeOrgRole, ROLES_EMISOR_FISCAL } from "../_shared/auth.ts";
import {
  basicAuthHeader,
  resolveFacturapiKey,
  resolveFacturapiKeyOtherAmbiente,
  facturapiResolverClient,
  FACTURAPI_BASE,
} from "../_shared/facturapiAuth.ts";
import {
  compararConfigRemota,
  COLS_WEBHOOK_CRED,
  elegirWebhookRemoto,
  patchVerificacion,
  secretPorAmbiente,
  tieneSecretPorAmbiente,
  urlWebhookEsperada,
  type CredencialWebhookRow,
  type FacturapiAmbiente,
} from "../_shared/facturapiWebhookConfig.ts";

import {
  metadatosErrorFacturapi,
  normalizarErrorFacturapi,
} from "../_shared/facturapiErrorNormalizado.ts";
import { leerWebhooks } from "./respuesta.ts";
import type { FacturapiWebhookRemoto } from "../_shared/facturapiSdk.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;

interface Body {
  organization_id?: string;
  ambiente?: string;
}

type JsonFn = (body: unknown, status?: number) => Response;

/**
 * `GET /webhooks` por REST (misma vía que `facturapi-test-conexion`): evita
 * arrastrar el import estático del SDK a esta función administrativa.
 */
async function listarWebhooksRemotos(apiKey: string): Promise<FacturapiWebhookRemoto[]> {
  const res = await fetch(`${FACTURAPI_BASE}/webhooks?limit=50`, {
    headers: { Authorization: basicAuthHeader(apiKey), Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const detalle = await res.text();
    throw Object.assign(new Error("facturapi_http_error"), {
      status: res.status,
      headers: res.headers,
      data: { message: detalle || res.statusText },
    });
  }
  return leerWebhooks(await res.json());
}

/**
 * Resuelve la API key del ambiente PEDIDO, sin mezclar ambientes: la activa si
 * coincide, o la del otro ambiente resuelta explícitamente.
 */
async function resolverKeyDelAmbiente(
  admin: SupabaseClient,
  orgId: string,
  ambiente: FacturapiAmbiente,
  json: JsonFn,
): Promise<{ apiKey: string } | { respuesta: Response }> {
  const resolverClient = facturapiResolverClient(admin);
  const resolved = await resolveFacturapiKey(resolverClient, orgId);
  if (!resolved.ok) return { respuesta: json(resolved.data, resolved.data.status) };
  if (resolved.data.ambiente === ambiente) return { apiKey: resolved.data.apiKey };
  const otra = await resolveFacturapiKeyOtherAmbiente(resolverClient, orgId);
  if (otra && otra.ambiente === ambiente) return { apiKey: otra.apiKey };
  return {
    respuesta: json({
      error: "ambiente_sin_credencial",
      message: "Esta organización no tiene clave de API configurada para el ambiente " +
        `${ambiente === "live" ? "Producción" : "Pruebas"}. Configúrala para poder verificarlo.`,
    }, 409),
  };
}


/** Lista los webhooks remotos; ante fallo deja constancia del estado `error`. */
async function listarOMarcarError(
  admin: SupabaseClient,
  orgId: string,
  ambiente: FacturapiAmbiente,
  apiKey: string,
  json: JsonFn,
): Promise<{ remotos: FacturapiWebhookRemoto[] } | { respuesta: Response }> {
  try {
    return { remotos: await listarWebhooksRemotos(apiKey) };
  } catch (err) {
    const norm = normalizarErrorFacturapi(err);
    console.error("[facturapi-verificar-webhook] listado remoto falló", metadatosErrorFacturapi(norm));
    const { error: updErr } = await admin.from("facturapi_credenciales")
      .update({
        [`webhook_estado_${ambiente}`]: "error",
        [`webhook_verificado_${ambiente}_at`]: new Date().toISOString(),
      })
      .eq("organization_id", orgId);
    if (updErr) {
      console.error("[facturapi-verificar-webhook] error status update failed", updErr.message);
      await captureEdgeException(new Error(`facturapi_credenciales update failed: ${updErr.message}`), {
        fn: "facturapi-verificar-webhook",
      });
    }
    return {
      respuesta: json({
        error: "verificacion_no_disponible",
        message: norm.mensajeUsuario,
        retryable: norm.reintentable,
        retry_after_segundos: norm.retryAfterSegundos ?? null,
      }, norm.status === 429 ? 429 : 502),
    };
  }
}


async function cargarCredencialWebhook(
  admin: SupabaseClient,
  orgId: string,
  json: JsonFn,
): Promise<{ row: CredencialWebhookRow | null } | { respuesta: Response }> {
  const { data: cred, error: credErr } = await admin
    .from("facturapi_credenciales")
    .select(COLS_WEBHOOK_CRED)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (credErr) {
    console.error("[facturapi-verificar-webhook] db read failed", credErr.message);
    await captureEdgeException(new Error(`facturapi_credenciales read failed: ${credErr.message}`), {
      fn: "facturapi-verificar-webhook",
      status_code: 503,
    });
    return { respuesta: json({ error: "db_unavailable" }, 503) };
  }
  return { row: cred as CredencialWebhookRow | null };
}

async function guardarDiagnosticoWebhook(
  admin: SupabaseClient,
  orgId: string,
  diagnostico: ReturnType<typeof compararConfigRemota>,
  json: JsonFn,
): Promise<Response> {
  const { error: saveErr } = await admin.from("facturapi_credenciales")
    .update(patchVerificacion(diagnostico))
    .eq("organization_id", orgId);
  if (saveErr) {
    console.error("[facturapi-verificar-webhook] diagnostico update failed", saveErr.message);
    await captureEdgeException(new Error(`facturapi_credenciales update failed: ${saveErr.message}`), {
      fn: "facturapi-verificar-webhook",
      status_code: 500,
    });
    return json({ error: "db_update_failed" }, 500);
  }
  return json({ ok: diagnostico.estado === "ok", diagnostico });
}

function diagnosticarRemotos(
  row: CredencialWebhookRow | null,
  ambiente: FacturapiAmbiente,
  urlsAceptadas: string[],
  remotos: FacturapiWebhookRemoto[],
) {
  const secretDelAmbiente = secretPorAmbiente(row, ambiente);
  const remoto = elegirWebhookRemoto(
    remotos,
    urlsAceptadas,
    ambiente === "live" ? row?.webhook_id_live : row?.webhook_id_sandbox,
  );
  return compararConfigRemota({
    ambiente,
    urlEsperada: urlsAceptadas,
    secretConfigurado: Boolean(secretDelAmbiente),
    // El legado ya no valida firmas cuando hay secret por ambiente.
    secretLegado: !secretDelAmbiente && !tieneSecretPorAmbiente(row) && Boolean(row?.webhook_secret),
    remoto,
  });
}

function esAmbienteValido(raw: unknown): raw is FacturapiAmbiente {
  return raw === "sandbox" || raw === "live";
}

Deno.serve(wrapEdgeHandler("facturapi-verificar-webhook", async (req) => {
  const preflight = handlePreflightStrict(req);
  if (preflight) return preflight;
  const json = makeJson(req);
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const body = await req.json().catch(() => ({})) as Body;
  const orgId = body.organization_id;
  if (!orgId) return json({ error: "missing_organization_id" }, 400);
  if (!esUuid(orgId)) return json({ error: "invalid_organization_id" }, 400);
  if (!esAmbienteValido(body.ambiente)) return json({ error: "ambiente_invalido" }, 400);
  const ambiente = body.ambiente;

  const auth = await authenticateOrRespond(req, json);
  if (auth instanceof Response) return auth;
  const admin = auth.adminClient;
  const permitido = await authorizeOrgRole(admin, auth.userId, orgId, ROLES_EMISOR_FISCAL);
  if (!permitido) return json({ error: "forbidden" }, 403);

  const loadedCred = await cargarCredencialWebhook(admin, orgId, json);
  if ("respuesta" in loadedCred) return loadedCred.respuesta;
  const row = loadedCred.row;
  // Aislamiento: el diagnóstico de un ambiente usa el secret de ESE ambiente.
  const urlsAceptadas = [
    urlWebhookEsperada(SUPABASE_URL, orgId),
    urlWebhookEsperada(SUPABASE_URL, orgId, ambiente),
  ];

  // La API key también es la del ambiente PEDIDO: si no es el activo se resuelve
  // la del otro ambiente explícitamente (nunca se inventa ni se reutiliza).
  const llave = await resolverKeyDelAmbiente(admin, orgId, ambiente, json);
  if ("respuesta" in llave) return llave.respuesta;
  const apiKey = llave.apiKey;

  const listado = await listarOMarcarError(admin, orgId, ambiente, apiKey, json);
  if ("respuesta" in listado) return listado.respuesta;
  const diagnostico = diagnosticarRemotos(row, ambiente, urlsAceptadas, listado.remotos);

  return await guardarDiagnosticoWebhook(admin, orgId, diagnostico, json);
}));
