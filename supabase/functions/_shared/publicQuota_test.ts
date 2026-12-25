import assert from "node:assert/strict";
import { offlineTest, SDK_URL } from "./supabaseSdkContract.ts";

const service = "fixture-service";
const anon = "fixture-anon";
const user = "fixture-caller";
const token = "fixture-tracking";
const cases = [
  { name: "client-error-log", operation: "log_client_error_v1", ip: 20, global: 200 },
  { name: "tracking-public", operation: "get_tracking_public", ip: 30, global: 600 },
] as const;
type Handler = (req: Request) => Promise<Response>;
type Call = { path: string; authorization: string | null; key: string | null; body: Record<string, unknown> };
type Mode = "ok" | "denied" | "limit" | "invalid" | "missing";
type Endpoint = typeof cases[number];

function verifyQuotas(calls: Call[], endpoint: Endpoint, mode: Mode) {
  const count = mode === "missing" ? 0 : ["denied", "invalid"].includes(mode) ? 1 : 2;
  assert.equal(calls.length, count);
  for (const [index, call] of calls.entries()) {
    assert.deepEqual(call, {
      path: "/rest/v1/rpc/check_ratelimit", authorization: "Bearer " + service, key: service,
      body: {
        p_key: endpoint.name + (index === 0 ? ":192.0.2.1" : ":global"),
        p_window_seconds: 60, p_max: index === 0 ? endpoint.ip : endpoint.global,
      },
    });
  }
}

async function verifyRequest(
  handler: Handler, endpoint: Endpoint, bearer: string | null, mode: Mode, calls: Call[],
) {
  const tracking = endpoint.name === "tracking-public";
  const headers = new Headers({ "cf-connecting-ip": "192.0.2.1" });
  if (bearer) headers.set("authorization", "Bearer " + bearer);
  const req = new Request(SDK_URL + (tracking ? "/?token=" + token : "/"), {
    headers, method: tracking ? "GET" : "POST",
    body: tracking ? undefined : JSON.stringify({ message: "test" }),
  });
  const response = await handler(req);
  const expected = mode === "ok" ? 200 : mode === "limit" ? 429 : 503;
  assert.equal(response.status, expected, endpoint.name + " " + mode);
  const output = await response.text();
  for (const secret of [service, user, anon, token]) assert.ok(!output.includes(secret));
  const operation = mode === "ok" ? calls.pop() : null;
  verifyQuotas(calls, endpoint, mode);
  if (mode !== "ok") {
    assert.equal(response.headers.get("retry-after"), mode === "limit" ? "17" : "30");
    assert.equal(JSON.parse(output).error, mode === "limit" ? "rate_limited" : "rate_limit_unavailable");
    return;
  }
  assert.ok(operation);
  assert.equal(operation.path, "/rest/v1/rpc/" + endpoint.operation);
  assert.equal(operation.key, anon);
  assert.equal(operation.authorization, "Bearer " + (tracking ? anon : bearer ?? anon));
  if (tracking) assert.deepEqual(operation.body, { p_token: token });
  else assert.equal(operation.body.p_message, "test");
}

// Ejecuta los dos adaptadores y el SDK reales sin iniciar servidores ni permitir red.
offlineTest("0204: sólo las cuotas usan service_role, incluso con un JWT entrante", async () => {
  const originalFetch = globalThis.fetch;
  const originalServe = Object.getOwnPropertyDescriptor(Deno, "serve")!;
  const originalEnv = Object.getOwnPropertyDescriptor(Deno, "env")!;
  const handlers: Handler[] = [];
  const calls: Call[] = [];
  const env: Record<string, string> = { SUPABASE_URL: SDK_URL, SUPABASE_ANON_KEY: anon };
  let mode: Mode = "ok";
  Object.defineProperty(Deno, "env", { ...originalEnv, value: { get: (key: string) => env[key] } });
  Object.defineProperty(Deno, "serve", { configurable: true, value: (fn: Handler) => handlers.push(fn) });
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init);
    const path = new URL(req.url).pathname;
    // El logger de tracking escribe metadatos aparte de las RPC del endpoint.
    if (path === "/rest/v1/app_logs") return new Response(null, { status: 201 });
    const call = {
      path, authorization: req.headers.get("authorization"), key: req.headers.get("apikey"),
      body: await req.json(),
    };
    calls.push(call);
    if (path === "/rest/v1/rpc/check_ratelimit") {
      if (call.authorization !== "Bearer " + service || mode === "denied") {
        return Response.json({ code: "42501", message: "permission denied" }, { status: 403 });
      }
      if (mode === "invalid") return Response.json({});
      if (mode === "limit" && calls.length === 2) return Response.json({ ok: false, retry_after: 17 });
      return Response.json({ ok: true });
    }
    return Response.json({ embarque: { id: "test" } });
  };

  try {
    await import("../client-error-log/index.ts");
    await import("../tracking-public/index.ts");
    assert.equal(handlers.length, 2);
    for (mode of ["ok", "denied", "limit", "invalid", "missing"] as const) {
      if (mode === "missing") delete env.SUPABASE_SERVICE_ROLE_KEY;
      else env.SUPABASE_SERVICE_ROLE_KEY = service;
      for (const [i, endpoint] of cases.entries()) {
        for (const bearer of [null, user]) {
          calls.length = 0;
          await verifyRequest(handlers[i], endpoint, bearer, mode, calls);
        }
      }
    }
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(Deno, "serve", originalServe);
    Object.defineProperty(Deno, "env", originalEnv);
  }
});
