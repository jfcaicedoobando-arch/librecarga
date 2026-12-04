// @ts-nocheck — Deno runtime.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ORG_ID = "22222222-2222-4222-8222-222222222222";
const SUPABASE_URL = "https://mock.supabase.test";
const jsonRes = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

async function loadHandler(): Promise<(req: Request) => Promise<Response>> {
  const originalServe = Deno.serve;
  let captured: ((req: Request) => Promise<Response>) | null = null;
  (Deno as { serve: unknown }).serve = (h: (req: Request) => Promise<Response>) => {
    captured = h;
    return {} as Deno.HttpServer<Deno.NetAddr>;
  };
  try {
    await import(`./index.ts?test=${crypto.randomUUID()}`);
  } finally {
    (Deno as { serve: unknown }).serve = originalServe;
  }
  if (!captured) throw new Error("No se capturó handler de Deno.serve");
  return captured;
}

async function withMockedRuntime(
  opts: {
    env?: Record<string, string | undefined>;
    fetchHandler: (url: URL, init?: RequestInit) => Response | Promise<Response>;
  },
  fn: (handler: (req: Request) => Promise<Response>) => Promise<void>,
) {
  const origFetch = globalThis.fetch;
  const origTimeout = globalThis.setTimeout;
  const origInterval = globalThis.setInterval;
  const origAbortTimeout = AbortSignal.timeout;
  const timeouts = new Set<ReturnType<typeof setTimeout>>();
  const intervals = new Set<ReturnType<typeof setInterval>>();
  globalThis.setTimeout = ((...a: Parameters<typeof setTimeout>) => { const id = origTimeout(...a); timeouts.add(id); return id; }) as typeof setTimeout;
  globalThis.setInterval = ((...a: Parameters<typeof setInterval>) => { const id = origInterval(...a); intervals.add(id); return id; }) as typeof setInterval;
  AbortSignal.timeout = () => new AbortController().signal;

  const baseEnv: Record<string, string | undefined> = {
    SUPABASE_URL, SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key",
    PRICING_GMAIL_ORG_IDS: ORG_ID, LOVABLE_API_KEY: "lovable-key", GOOGLE_MAIL_API_KEY: "gmail-key", SENTRY_DSN: undefined,
    ...opts.env,
  };
  const prevEnv = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(baseEnv)) {
    prevEnv.set(k, Deno.env.get(k));
    if (v === undefined) Deno.env.delete(k); else Deno.env.set(k, v);
  }
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    return await opts.fetchHandler(url, init);
  };
  try {
    await fn(await loadHandler());
  } finally {
    await new Promise((r) => origTimeout(r, 0));
    for (const id of intervals) clearInterval(id);
    for (const id of timeouts) clearTimeout(id);
    globalThis.setTimeout = origTimeout;
    globalThis.setInterval = origInterval;
    globalThis.fetch = origFetch;
    AbortSignal.timeout = origAbortTimeout;
    for (const [k, v] of prevEnv.entries()) {
      if (v === undefined) Deno.env.delete(k); else Deno.env.set(k, v);
    }
  }
}

function authAndRoleFetch(overrides?: {
  role?: string | null;
  rlStatus?: number;
  rlBody?: unknown;
  gmailHandler?: (url: URL, init?: RequestInit) => Response | Promise<Response>;
}) {
  return (url: URL, init?: RequestInit) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "user-1", email: "pricing@empresa.test" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes([]);
    if (url.pathname === "/rest/v1/organization_members") {
      const role = overrides?.role === undefined ? "ejecutivo_pricing" : overrides.role;
      return jsonRes(role ? [{ role }] : []);
    }
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") {
      return jsonRes(overrides?.rlBody ?? { ok: true }, overrides?.rlStatus ?? 200);
    }
    if (url.hostname === "connector-gateway.lovable.dev" && overrides?.gmailHandler) {
      return overrides.gmailHandler(url, init);
    }
    throw new Error(`Unexpected fetch: ${url.href}`);
  };
}

const postOrg = (organizationId: string) =>
  new Request("https://mock.invalid/", {
    method: "POST",
    headers: { Authorization: "Bearer valid-token", "Content-Type": "application/json" },
    body: JSON.stringify({ organizationId }),
  });

Deno.test("extraer-tarifas-correo: OPTIONS preflight responde strict CORS", async () => {
  await withMockedRuntime({ fetchHandler: () => { throw new Error("No debe hacer fetch"); } }, async (handler) => {
    const evil = await handler(new Request("https://mock.invalid/", { method: "OPTIONS", headers: { Origin: "https://evil.example" } }));
    assertEquals(evil.status, 200);
    assertEquals(evil.headers.get("Access-Control-Allow-Origin"), "null");
    const ok = await handler(new Request("https://mock.invalid/", { method: "OPTIONS", headers: { Origin: "https://librecarga.com" } }));
    assertEquals(ok.status, 200);
    assertEquals(ok.headers.get("Access-Control-Allow-Origin"), "https://librecarga.com");
  });
});

Deno.test("extraer-tarifas-correo: sin Bearer token responde 401", async () => {
  await withMockedRuntime({ fetchHandler: () => { throw new Error("No debe llamar auth"); } }, async (handler) => {
    const res = await handler(new Request("https://mock.invalid/", { method: "POST", body: JSON.stringify({ organizationId: ORG_ID }) }));
    assertEquals(res.status, 401);
  });
});

Deno.test("extraer-tarifas-correo: organizationId inválido 400, org fuera de allowlist 403 y rol ajeno 403", async () => {
  await withMockedRuntime({ fetchHandler: authAndRoleFetch({ role: "vendedor" }) }, async (handler) => {
    const bad = await handler(postOrg("no-es-uuid"));
    assertEquals(bad.status, 400);
    assertEquals((await bad.json()).error, "Falta una organización válida");

    const notAllowed = await handler(postOrg(OTHER_ORG_ID));
    assertEquals(notAllowed.status, 403);
    assertEquals((await notAllowed.json()).error, "La integración de Gmail no está habilitada para esta organización");

    const forbidden = await handler(postOrg(ORG_ID));
    assertEquals(forbidden.status, 403);
    assertEquals((await forbidden.json()).error, "No tienes permiso para extraer tarifas del correo");
  });
});

Deno.test("extraer-tarifas-correo: check_ratelimit error falla cerrado 503 y ok=false responde 429", async () => {
  await withMockedRuntime({
    fetchHandler: authAndRoleFetch({ rlStatus: 500, rlBody: { message: "rpc down" } }),
  }, async (handler) => {
    const res = await handler(postOrg(ORG_ID));
    assertEquals(res.status, 503);
    assertEquals((await res.json()).error, "rate_limit_unavailable");
  });

  await withMockedRuntime({
    fetchHandler: authAndRoleFetch({ rlBody: { ok: false, retry_after: 42 } }),
  }, async (handler) => {
    const res = await handler(postOrg(ORG_ID));
    assertEquals(res.status, 429);
    assertEquals(res.headers.get("Retry-After"), "42");
  });
});

Deno.test("extraer-tarifas-correo: sin llaves de Gmail responde 500", async () => {
  await withMockedRuntime({ env: { GOOGLE_MAIL_API_KEY: undefined }, fetchHandler: authAndRoleFetch() }, async (handler) => {
    const res = await handler(postOrg(ORG_ID));
    assertEquals(res.status, 500);
    assertEquals((await res.json()).error, "La conexión de Gmail no está configurada en el servidor");
  });
});

Deno.test("extraer-tarifas-correo: lee correos, decodifica texto/adjunto xlsx y aísla errores por proveedor", async () => {
  const plainB64Url = btoa("Tarifa FCL 40HC USD 2500").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  await withMockedRuntime({
    fetchHandler: authAndRoleFetch({
      gmailHandler: (url) => {
        const q = url.searchParams.get("q") ?? "";
        if (url.pathname.endsWith("/users/me/messages") && q.includes("longsailing.net")) return jsonRes({ messages: [{ id: "msg-ls" }] });
        if (url.pathname.endsWith("/users/me/messages/msg-ls")) {
          return jsonRes({
            payload: {
              headers: [{ name: "Subject", value: "Rates Q4 Longsail" }, { name: "Date", value: "Mon, 01 Dec 2026 10:00:00 +0000" }],
              parts: [{ mimeType: "text/plain", body: { data: plainB64Url } }, { filename: "tarifas.XLSX", body: { attachmentId: "att-1" } }],
            },
          });
        }
        if (url.pathname.endsWith("/users/me/messages/msg-ls/attachments/att-1")) return jsonRes({ data: "UEsDBBQAAAAI" });
        if (url.pathname.endsWith("/users/me/messages") && q.includes("szgolden-shipping.com")) return new Response("timeout", { status: 502 });
        return jsonRes({ messages: [] });
      },
    }),
  }, async (handler) => {
    const res = await handler(postOrg(ORG_ID));
    assertEquals(res.status, 200);
    const body = await res.json();
    assertEquals(body.correos.length, 4);
    const longsail = body.correos.find((c: { proveedor: string }) => c.proveedor === "longsail");
    assertEquals(longsail.asunto, "Rates Q4 Longsail");
    assertEquals(longsail.textoPlano, "Tarifa FCL 40HC USD 2500");
    assertEquals(longsail.xlsxNombre, "tarifas.XLSX");
    assertEquals(longsail.xlsxBase64, "UEsDBBQAAAAI");
    assertEquals(body.correos.find((c: { proveedor: string }) => c.proveedor === "golden").error, "No se pudo consultar el correo de este proveedor en este momento.");
    assertEquals(body.correos.find((c: { proveedor: string }) => c.proveedor === "oriental").error, "Sin correos recientes de este proveedor");
  });
});
