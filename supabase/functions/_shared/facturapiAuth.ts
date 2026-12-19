/**
 * facturapiAuth — Resuelve la API key de FacturApi para una organización
 * (multi-tenant) consultando `public.facturapi_credenciales`.
 *
 * La tabla guarda el NOMBRE del secret donde vive la API key; la key real
 * vive como secret de Supabase (`FACTURAPI_KEY_<ORG>_SANDBOX|LIVE`).
 *
 * P1-4 / Paso 15: fail-closed por organización, SIN excepciones. Si la org no
 * tiene fila en `facturapi_credenciales`, la resolución falla con 412. Ya no
 * existe ningún fallback al secret global `FACTURAPI_KEY` ni a
 * `LEGACY_FACTURAPI_ORG_ID` / `LEGACY_FACTURAPI_AMBIENTE` (retirado el
 * 2026-09-21: la única organización que lo usaba ya tiene credencial propia).
 * Las únicas keys que se leen del entorno son los secrets nombrados por
 * organización declarados en la tabla (`secretName`).
 *
 * El mensaje de error devuelto al cliente es genérico en español y NUNCA
 * incluye nombres de secrets ni detalles internos; esos detalles sólo se
 * registran en logs del servidor (`console.error`).
 *
 * Uso típico en una edge function:
 *
 *   const resolved = await resolveFacturapiKey(supabase, factura.organization_id);
 *   if (!resolved.ok) return json(resolved.data, resolved.data.status);
 *   const { apiKey, baseUrl } = resolved.data;
 */

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";



export const FACTURAPI_BASE = "https://www.facturapi.io/v2";
const FACTURAPI_SECRET_RE = /^FACTURAPI_(?:KEY|SANDBOX|LIVE)_[A-Z0-9_]+$/;

/** Header `Authorization: Basic ...` para Facturapi (usuario = api key, password vacío). */
export function basicAuthHeader(apiKey: string): string {
  const g = globalThis as { Buffer?: { from: (s: string) => { toString: (enc: string) => string } } };
  const b64 = typeof btoa === "function"
    ? btoa(`${apiKey}:`)
    : g.Buffer!.from(`${apiKey}:`).toString("base64");
  return `Basic ${b64}`;
}

/** Forma mínima estructural del cliente de Supabase que necesitamos aquí. */
interface FacturapiCredencialRow {
  ambiente: string | null;
  api_key_sandbox_secret_name: string | null;
  api_key_live_secret_name: string | null;
  api_key_sandbox_vault_id: string | null;
  api_key_live_vault_id: string | null;
  facturapi_org_id: string | null;
}
interface ResolverQueryClient {
  from: (table: "facturapi_credenciales") => {
    select: (cols: "ambiente, api_key_sandbox_secret_name, api_key_live_secret_name, api_key_sandbox_vault_id, api_key_live_vault_id, facturapi_org_id") => {
      eq: (col: "organization_id", val: string) => {
        // RTC-01: thenable de PostgREST (no `Promise` nominal).
        maybeSingle: () => PromiseLike<{ data: FacturapiCredencialRow | null; error: unknown }>;
      };
    };
  };
  rpc?: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: string | null; error: unknown }>;
}

export type SupabaseLike = ResolverQueryClient;

/** Finite query port for callers whose inferred SDK builders exceed TS depth. */
export function facturapiResolverClient(client: SupabaseClient): ResolverQueryClient {
  return {
    from: (table) => ({
      select: (columns) => ({
        eq: (column, value) => ({
          maybeSingle: () => client.from(table).select(columns).eq(column, value)
            .maybeSingle<FacturapiCredencialRow>(),
        }),
      }),
    }),
    rpc: async (fn, args) => {
      const { data, error } = await client.rpc(fn, args);
      return { data: typeof data === "string" ? data : null, error };
    },
  };
}

export type FacturapiAmbiente = "sandbox" | "live";

export interface FacturapiResolved {
  apiKey: string;
  ambiente: FacturapiAmbiente;
  baseUrl: string;
  facturapiOrgId: string | null;
}

export interface FacturapiResolveError {
  error: "org_facturapi_not_configured" | "missing_facturapi_key" | "facturapi_credentials_unavailable";
  message: string;
  status: number;
}

export type FacturapiResolveResult =
  | { ok: true; data: FacturapiResolved }
  | { ok: false; data: FacturapiResolveError };

const GENERIC_NOT_CONFIGURED_MSG =
  "Esta organización no tiene FacturApi configurado. Ve a Configuración → Facturación electrónica.";

function credencialNoConfigurada(): FacturapiResolveResult {
  return {
    ok: false,
    data: {
      error: "org_facturapi_not_configured",
      message: GENERIC_NOT_CONFIGURED_MSG,
      status: 412,
    },
  };
}

let adminSingleton: SupabaseClient | null = null;
/**
 * Cliente admin (service_role) para llamar RPCs privilegiadas como
 * `get_facturapi_api_key_internal`, que están REVOKE FROM authenticated.
 * En producción SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY siempre existen.
 * En tests (Deno.test aislado) no están seteados → devolvemos null y
 * `tryVaultKey` usa el cliente mock inyectado por el caller.
 */
function getAdminClient(): SupabaseClient | null {
  if (adminSingleton) return adminSingleton;
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return null;
  const client = createClient(url, key, {
    auth: { persistSession: false },
  });
  adminSingleton = client;
  return adminSingleton;
}

async function tryVaultKey(
  supabase: SupabaseLike,
  organizationId: string,
  ambiente: FacturapiAmbiente,
  vaultId: string | null,
): Promise<string | null> {
  if (!vaultId) return null;
  // La RPC está GRANTed sólo a service_role; el cliente user-scoped
  // (Authorization: Bearer <user_jwt>) recibe permission denied. Usamos
  // un cliente admin dedicado; fallback al mock del caller en tests.
  const client = getAdminClient() ?? supabase;
  if (!client.rpc) return null;
  const { data, error } = await client.rpc("get_facturapi_api_key_internal", {

    p_org_id: organizationId,
    p_ambiente: ambiente,
  });
  if (error) return null;
  return typeof data === "string" && data.length > 0 ? data : null;
}

function resolveSecretName(cred: FacturapiCredencialRow, ambiente: FacturapiAmbiente): string | null {
  return ambiente === "live" ? cred.api_key_live_secret_name : cred.api_key_sandbox_secret_name;
}

/**
 * Carga credenciales de FacturApi para una organización y resuelve la API key
 * desde el secret apropiado según el ambiente (sandbox/live).
 */
export async function resolveFacturapiKey(
  supabase: SupabaseLike,
  organizationId: string,
  ambienteIntento?: FacturapiAmbiente,
): Promise<FacturapiResolveResult> {
  const { data: cred, error: credError }: { data: FacturapiCredencialRow | null; error: unknown } = await supabase
    .from("facturapi_credenciales")
    .select(
      "ambiente, api_key_sandbox_secret_name, api_key_live_secret_name, api_key_sandbox_vault_id, api_key_live_vault_id, facturapi_org_id",
    )
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (credError) {
    console.error("[facturapiAuth] error al consultar facturapi_credenciales", {
      organizationId,
      code: (credError as { code?: unknown } | null)?.code,
    });
    return {
      ok: false,
      data: {
        error: "facturapi_credentials_unavailable",
        message: "No pudimos consultar las credenciales de FacturApi en este momento.",
        status: 503,
      },
    };
  }

  // Fail-closed absoluto: sin credencial explícita no se timbra (Paso 15).
  if (!cred) return credencialNoConfigurada();

  const ambiente = ambienteIntento ?? (cred.ambiente === "live" ? "live" : "sandbox");
  const vaultId = ambiente === "live" ? cred.api_key_live_vault_id : cred.api_key_sandbox_vault_id;

  const vaultKey = await tryVaultKey(supabase, organizationId, ambiente, vaultId);
  if (vaultKey) {
    return {
      ok: true,
      data: {
        apiKey: vaultKey,
        ambiente,
        baseUrl: FACTURAPI_BASE,
        facturapiOrgId: cred.facturapi_org_id ?? null,
      },
    };
  }

  const secretName = resolveSecretName(cred, ambiente);
  if (!secretName || !FACTURAPI_SECRET_RE.test(secretName)) {
    console.error("[facturapiAuth] org sin secret_name válido asignado para su ambiente", {
      organizationId, ambiente,
    });
    return {
      ok: false,
      data: {
        error: "org_facturapi_not_configured",
        message: GENERIC_NOT_CONFIGURED_MSG,
        status: 412,
      },
    };
  }

  const apiKey = Deno.env.get(secretName) ?? "";
  if (!apiKey) {
    // No revelar el nombre del secret al cliente; sólo en logs de servidor.
    console.error("[facturapiAuth] secret configurado en BD pero ausente en el entorno", {
      organizationId, ambiente, secretName,
    });
    return {
      ok: false,
      data: {
        error: "missing_facturapi_key",
        message: "FacturApi no está disponible en este momento para esta organización.",
        status: 500,
      },
    };
  }

  return {
    ok: true,
    data: {
      apiKey,
      ambiente,
      baseUrl: FACTURAPI_BASE,
      facturapiOrgId: cred.facturapi_org_id ?? null,
    },
  };
}

/**
 * Devuelve la API key del ambiente OPUESTO al configurado en la org, si
 * existe. Sirve como fallback para facturas históricas timbradas en un
 * ambiente distinto al actual (típico cuando la org migra de sandbox → live
 * y las facturas viejas siguen guardando su `facturapi_id` original).
 * Devuelve `null` si no hay credencial, no hay secret configurado o si el
 * secret está vacío.
 */
export async function resolveFacturapiKeyOtherAmbiente(
  supabase: SupabaseLike,
  organizationId: string,
): Promise<{ apiKey: string; ambiente: FacturapiAmbiente } | null> {
  const { data: cred, error: credError }: { data: FacturapiCredencialRow | null; error: unknown } = await supabase
    .from("facturapi_credenciales")
    .select(
      "ambiente, api_key_sandbox_secret_name, api_key_live_secret_name, api_key_sandbox_vault_id, api_key_live_vault_id, facturapi_org_id",
    )
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (credError) {
    console.error("[facturapiAuth] error al consultar facturapi_credenciales (other ambiente)", {
      organizationId,
      code: (credError as { code?: unknown } | null)?.code,
    });
    return null;
  }
  if (!cred) return null;
  const current: FacturapiAmbiente = cred.ambiente === "live" ? "live" : "sandbox";
  const other: FacturapiAmbiente = current === "live" ? "sandbox" : "live";
  const vaultId = other === "live" ? cred.api_key_live_vault_id : cred.api_key_sandbox_vault_id;
  const vaultKey = await tryVaultKey(supabase, organizationId, other, vaultId);
  if (vaultKey) return { apiKey: vaultKey, ambiente: other };
  const secretName = other === "live" ? cred.api_key_live_secret_name : cred.api_key_sandbox_secret_name;
  if (!secretName || !FACTURAPI_SECRET_RE.test(secretName)) return null;
  const apiKey = Deno.env.get(secretName) ?? "";
  if (!apiKey) return null;
  return { apiKey, ambiente: other };
}



