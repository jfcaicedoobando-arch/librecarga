/**
 * Tests del helper `resolveFacturapiKey` — verifica multi-tenant routing y
 * errores claros. Paso 15: el fallback legado (`FACTURAPI_KEY` global +
 * `LEGACY_FACTURAPI_*`) fue retirado; las pruebas de abajo lo congelan:
 * incluso con esos secrets presentes, una org sin fila falla cerrado (412).
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { resolveFacturapiKey } from "./facturapiAuth.ts";

interface Row {
  ambiente: string;
  api_key_sandbox_secret_name: string | null;
  api_key_live_secret_name: string | null;
  api_key_sandbox_vault_id: string | null;
  api_key_live_vault_id: string | null;
  facturapi_org_id: string | null;
}

function makeSupabase(row: Row | null, rpcImpl?: (fn: string, args: Record<string, unknown>) => Promise<{ data: string | null; error: unknown }>) {
  return {
    from() {
      return {
        select() {
          return {
            eq() {
              return {
                maybeSingle: () => Promise.resolve({ data: row, error: null }),
              };
            },
          };
        },
      };
    },
    rpc: rpcImpl ?? (() => Promise.resolve({ data: null, error: null })),
  };
}

const ENV_KEYS = [
  "FACTURAPI_KEY",
  "FACTURAPI_KEY_ORG1_SANDBOX",
  "FACTURAPI_KEY_ORG1_LIVE",
  "LEGACY_FACTURAPI_ORG_ID",
  "LEGACY_FACTURAPI_AMBIENTE",
] as const;

async function withCleanEnv(fn: () => Promise<void> | void): Promise<void> {
  const prev = new Map<string, string | undefined>();
  for (const k of ENV_KEYS) {
    prev.set(k, Deno.env.get(k));
    Deno.env.delete(k);
  }
  try {
    await fn();
  } finally {
    for (const k of ENV_KEYS) {
      const v = prev.get(k);
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  }
}

Deno.test("resolveFacturapiKey: recupera un intento sandbox con su llave aunque el ambiente activo sea live", async () => {
  const llamadas: unknown[] = [];
  const sb = makeSupabase({
    ambiente: "live",
    api_key_sandbox_secret_name: null,
    api_key_live_secret_name: null,
    api_key_sandbox_vault_id: "vault-sandbox",
    api_key_live_vault_id: "vault-live",
    facturapi_org_id: "fapi_org_1",
  }, (fn, args) => {
    llamadas.push([fn, args]);
    return Promise.resolve({ data: `key-${args.p_ambiente}`, error: null });
  });
  const actual = await resolveFacturapiKey(sb, "org-1");
  const historico = await resolveFacturapiKey(sb, "org-1", "sandbox");
  assertEquals(actual.ok && actual.data.apiKey, "key-live");
  assertEquals(historico.ok && historico.data.apiKey, "key-sandbox");
  assertEquals(llamadas, [
    ["get_facturapi_api_key_internal", { p_org_id: "org-1", p_ambiente: "live" }],
    ["get_facturapi_api_key_internal", { p_org_id: "org-1", p_ambiente: "sandbox" }],
  ]);
});


Deno.test("resolveFacturapiKey: usa secret sandbox cuando ambiente=sandbox", () => withCleanEnv(async () => {
  Deno.env.set("FACTURAPI_KEY_ORG1_SANDBOX", "sk_test_abc");
  const sb = makeSupabase({
    ambiente: "sandbox",
    api_key_sandbox_secret_name: "FACTURAPI_KEY_ORG1_SANDBOX",
    api_key_live_secret_name: "FACTURAPI_KEY_ORG1_LIVE",
    api_key_sandbox_vault_id: null,
    api_key_live_vault_id: null,
    facturapi_org_id: "fapi_org_1",
  });
  const res = await resolveFacturapiKey(sb, "org-1");
  if (!res.ok) throw new Error("esperaba ok");
  assertEquals(res.data.apiKey, "sk_test_abc");
  assertEquals(res.data.ambiente, "sandbox");
}));

Deno.test("resolveFacturapiKey: usa secret live cuando ambiente=live", () => withCleanEnv(async () => {
  Deno.env.set("FACTURAPI_KEY_ORG1_LIVE", "sk_live_xyz");
  const sb = makeSupabase({
    ambiente: "live",
    api_key_sandbox_secret_name: "FACTURAPI_KEY_ORG1_SANDBOX",
    api_key_live_secret_name: "FACTURAPI_KEY_ORG1_LIVE",
    api_key_sandbox_vault_id: null,
    api_key_live_vault_id: null,
    facturapi_org_id: "fapi_org_1",
  });
  const res = await resolveFacturapiKey(sb, "org-1");
  if (!res.ok) throw new Error("esperaba ok");
  assertEquals(res.data.apiKey, "sk_live_xyz");
  assertEquals(res.data.ambiente, "live");
}));

Deno.test("resolveFacturapiKey: 412 si la org no tiene fila en facturapi_credenciales", () => withCleanEnv(async () => {
  const sb = makeSupabase(null);
  const res = await resolveFacturapiKey(sb, "org-sin-config");
  if (res.ok) throw new Error("esperaba error");
  assertEquals(res.data.error, "org_facturapi_not_configured");
  assertEquals(res.data.status, 412);
}));

Deno.test("resolveFacturapiKey: ninguna org usa FACTURAPI_KEY global (fail-closed)", () => withCleanEnv(async () => {
  Deno.env.set("FACTURAPI_KEY", "sk_legacy_999");
  const sb = makeSupabase(null);
  const res = await resolveFacturapiKey(sb, "org-1");
  if (res.ok) throw new Error("esperaba error (fail-closed)");
  assertEquals(res.data.error, "org_facturapi_not_configured");
  assertEquals(res.data.status, 412);
}));

Deno.test("resolveFacturapiKey: con FACTURAPI_KEY y LEGACY_* presentes, la org sin fila sigue fail-closed (fallback retirado)", () => withCleanEnv(async () => {
  // Escenario de regresión: alguien vuelve a poner los tres secrets del
  // fallback retirado. El resolver debe ignorarlos por completo.
  Deno.env.set("FACTURAPI_KEY", "sk_legacy_999");
  Deno.env.set("LEGACY_FACTURAPI_ORG_ID", "org-legacy");
  Deno.env.set("LEGACY_FACTURAPI_AMBIENTE", "live");
  const sb = makeSupabase(null);

  for (const org of ["org-legacy", "org-otra-distinta"]) {
    const res = await resolveFacturapiKey(sb, org);
    if (res.ok) throw new Error(`${org} NO debe resolver: el fallback legado fue retirado`);
    assertEquals(res.data.error, "org_facturapi_not_configured");
    assertEquals(res.data.status, 412);
  }
}));

Deno.test("resolveFacturapiKey: dos orgs — la configurada usa su key propia, la otra jamás toca la global", () => withCleanEnv(async () => {
  Deno.env.set("FACTURAPI_KEY", "sk_global_never_used");
  Deno.env.set("FACTURAPI_KEY_ORG1_SANDBOX", "sk_org1_own_key");
  const sbOrg1 = makeSupabase({
    ambiente: "sandbox",
    api_key_sandbox_secret_name: "FACTURAPI_KEY_ORG1_SANDBOX",
    api_key_live_secret_name: null,
    api_key_sandbox_vault_id: null,
    api_key_live_vault_id: null,
    facturapi_org_id: "fapi_org_1",
  });
  const resOrg1 = await resolveFacturapiKey(sbOrg1, "org-1");
  if (!resOrg1.ok) throw new Error("esperaba ok");
  assertEquals(resOrg1.data.apiKey, "sk_org1_own_key");

  const sbOrgSinConfig = makeSupabase(null);
  const resOrg2 = await resolveFacturapiKey(sbOrgSinConfig, "org-2-sin-config");
  if (resOrg2.ok) throw new Error("esperaba error (fail-closed: sin credencial propia no hay key)");
  assertEquals(resOrg2.data.error, "org_facturapi_not_configured");
}));

Deno.test("resolveFacturapiKey: mensaje al cliente es genérico y no expone nombres de secrets", () => withCleanEnv(async () => {
  const sb = makeSupabase({
    ambiente: "sandbox",
    api_key_sandbox_secret_name: "FACTURAPI_KEY_ORG1_SANDBOX",
    api_key_live_secret_name: null,
    api_key_sandbox_vault_id: null,
    api_key_live_vault_id: null,
    facturapi_org_id: null,
  });
  const res = await resolveFacturapiKey(sb, "org-1");
  if (res.ok) throw new Error("esperaba error");
  assertEquals(res.data.error, "missing_facturapi_key");
  if (res.data.message.includes("FACTURAPI_KEY_ORG1_SANDBOX")) {
    throw new Error("el mensaje al cliente no debe exponer el nombre del secret");
  }
}));

Deno.test("resolveFacturapiKey: 500 si el secret name existe en la tabla pero el env var falta", () => withCleanEnv(async () => {
  const sb = makeSupabase({
    ambiente: "sandbox",
    api_key_sandbox_secret_name: "FACTURAPI_KEY_ORG1_SANDBOX",
    api_key_live_secret_name: null,
    api_key_sandbox_vault_id: null,
    api_key_live_vault_id: null,
    facturapi_org_id: null,
  });
  const res = await resolveFacturapiKey(sb, "org-1");
  if (res.ok) throw new Error("esperaba error");
  assertEquals(res.data.error, "missing_facturapi_key");
  assertEquals(res.data.status, 500);
}));

Deno.test("resolveFacturapiKey: 412 cuando el ambiente activo no tiene secret_name asignado", () => withCleanEnv(async () => {
  const sb = makeSupabase({
    ambiente: "live",
    api_key_sandbox_secret_name: "FACTURAPI_KEY_ORG1_SANDBOX",
    api_key_live_secret_name: null,
    api_key_sandbox_vault_id: null,
    api_key_live_vault_id: null,
    facturapi_org_id: null,
  });
  const res = await resolveFacturapiKey(sb, "org-1");
  if (res.ok) throw new Error("esperaba error");
  assertEquals(res.data.error, "org_facturapi_not_configured");
  assertEquals(res.data.status, 412);
}));

Deno.test("resolveFacturapiKey: usa RPC vault cuando vault_id está presente", () => withCleanEnv(async () => {
  const sb = makeSupabase(
    {
      ambiente: "sandbox",
      api_key_sandbox_secret_name: null,
      api_key_live_secret_name: null,
      api_key_sandbox_vault_id: "11111111-1111-1111-1111-111111111111",
      api_key_live_vault_id: null,
      facturapi_org_id: "fapi_org_1",
    },
    (fn, args) => {
      if (fn === "get_facturapi_api_key_internal" && args.p_ambiente === "sandbox") {
        return Promise.resolve({ data: "sk_test_from_vault", error: null });
      }
      return Promise.resolve({ data: null, error: null });
    },
  );
  const res = await resolveFacturapiKey(sb, "org-1");
  if (!res.ok) throw new Error("esperaba ok");
  assertEquals(res.data.apiKey, "sk_test_from_vault");
  assertEquals(res.data.ambiente, "sandbox");
}));

Deno.test("resolveFacturapiKey: si el RPC vault falla, cae al fallback env", () => withCleanEnv(async () => {
  Deno.env.set("FACTURAPI_KEY_ORG1_SANDBOX", "sk_test_env_fallback");
  const sb = makeSupabase(
    {
      ambiente: "sandbox",
      api_key_sandbox_secret_name: "FACTURAPI_KEY_ORG1_SANDBOX",
      api_key_live_secret_name: null,
      api_key_sandbox_vault_id: "11111111-1111-1111-1111-111111111111",
      api_key_live_vault_id: null,
      facturapi_org_id: null,
    },
    () => Promise.resolve({ data: null, error: { message: "rpc failed" } }),
  );
  const res = await resolveFacturapiKey(sb, "org-1");
  if (!res.ok) throw new Error("esperaba ok (fallback env)");
  assertEquals(res.data.apiKey, "sk_test_env_fallback");
}));

Deno.test("resolveFacturapiKey: error de BD en facturapi_credenciales devuelve 503", () => withCleanEnv(async () => {
  const sb = {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: { code: "08006", message: "db down" } }) }) }) }),
  };
  const res = await resolveFacturapiKey(sb, "org-1");
  if (res.ok) throw new Error("esperaba error 503");
  assertEquals(res.data.error, "facturapi_credentials_unavailable");
  assertEquals(res.data.status, 503);
}));
