/**
 * N51 (Ola 4): rate-limit fail-closed, límite de tamaño de body y llave
 * por IP independiente de x-client-info.
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildRateLimitKey, getClientIp, handleClientErrorLog, MAX_BODY_BYTES } from "./index.ts";

type RpcReply = { data: unknown; error: { message: string } | null };

function fakeClient(reply: (fn: string) => RpcReply) {
  return { rpc: (fn: string) => Promise.resolve(reply(fn)) };
}

Deno.test("buildRateLimitKey: ignora x-client-info arbitrario y usa sólo IP", () => {
  const req = new Request("https://x", {
    headers: { "cf-connecting-ip": "1.2.3.4", "x-client-info": "spoofed-1" },
  });
  assertEquals(buildRateLimitKey(req), "client-error-log:1.2.3.4");
});

Deno.test("getClientIp: prefiere cf-connecting-ip y x-real-ip sobre x-forwarded-for", () => {
  const cf = new Request("https://x", {
    headers: { "cf-connecting-ip": "2.2.2.2", "x-real-ip": "3.3.3.3", "x-forwarded-for": "4.4.4.4" },
  });
  assertEquals(getClientIp(cf), "2.2.2.2");
  const real = new Request("https://x", {
    headers: { "x-real-ip": "3.3.3.3", "x-forwarded-for": "4.4.4.4" },
  });
  assertEquals(getClientIp(real), "3.3.3.3");
  const xff = new Request("https://x", { headers: { "x-forwarded-for": "9.9.9.9, 10.0.0.1" } });
  assertEquals(getClientIp(xff), "9.9.9.9");
});

Deno.test("handleClientErrorLog: Content-Length > 64KB → 413 sin llamar RPC", async () => {
  let rpcCalls = 0;
  const client = fakeClient(() => {
    rpcCalls++;
    return { data: { ok: true }, error: null };
  });
  const req = new Request("https://x", {
    method: "POST",
    headers: { "content-length": String(MAX_BODY_BYTES + 1) },
  });
  const res = await handleClientErrorLog(req, client, "req-1", client);
  assertEquals(res.status, 413);
  assertEquals(rpcCalls, 0);
});

Deno.test("handleClientErrorLog: body chunked > 64KB sin Content-Length → 413", async () => {
  const client = fakeClient((fn: string) =>
    fn === "check_ratelimit" ? { data: { ok: true }, error: null } : { data: {}, error: null },
  );
  const raw = JSON.stringify({ message: "x".repeat(MAX_BODY_BYTES + 10) });
  const req = new Request("https://x", { method: "POST", body: raw });
  const res = await handleClientErrorLog(req, client, "req-1", client);
  assertEquals(res.status, 413);
});

Deno.test("handleClientErrorLog: RPC de rate-limit falla → 503 fail-closed (no inserta)", async () => {
  let logInsertCalled = false;
  const client = fakeClient((fn: string) => {
    if (fn === "check_ratelimit") return { data: null, error: { message: "boom" } };
    logInsertCalled = true;
    return { data: {}, error: null };
  });
  const req = new Request("https://x", {
    method: "POST",
    body: JSON.stringify({ message: "hola" }),
  });
  const res = await handleClientErrorLog(req, client, "req-1", client);
  assertEquals(res.status, 503);
  const body = await res.json();
  assertEquals(body.error, "rate_limit_unavailable");
  assertEquals(logInsertCalled, false);
});

Deno.test("handleClientErrorLog: rate limit excedido → 429 con Retry-After", async () => {
  const client = fakeClient((fn: string) =>
    fn === "check_ratelimit"
      ? { data: { ok: false, retry_after: 42 }, error: null }
      : { data: {}, error: null },
  );
  const req = new Request("https://x", { method: "POST", body: JSON.stringify({ message: "hola" }) });
  const res = await handleClientErrorLog(req, client, "req-1", client);
  assertEquals(res.status, 429);
  assertEquals(res.headers.get("Retry-After"), "42");
});

Deno.test("handleClientErrorLog: flujo normal inserta y responde 200", async () => {
  const client = fakeClient((fn: string) =>
    fn === "check_ratelimit"
      ? { data: { ok: true }, error: null }
      : { data: {}, error: null },
  );
  const req = new Request("https://x", { method: "POST", body: JSON.stringify({ message: "hola" }) });
  const res = await handleClientErrorLog(req, client, "req-1", client);
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.ok, true);
});

Deno.test("handleClientErrorLog: JSON inválido → 400", async () => {
  const client = fakeClient(() => ({ data: { ok: true }, error: null }));
  const req = new Request("https://x", { method: "POST", body: "{no-json" });
  const res = await handleClientErrorLog(req, client, "req-1", client);
  assertEquals(res.status, 400);
});

for (const payload of [null, 123, "texto", true, []]) {
  Deno.test(`handleClientErrorLog: raíz ${JSON.stringify(payload)} → 400 sin insertar`, async () => {
    let inserts = 0;
    const client = fakeClient((fn: string) => {
      if (fn === "check_ratelimit") return { data: { ok: true }, error: null };
      inserts++;
      return { data: {}, error: null };
    });
    const req = new Request("https://x", { method: "POST", body: JSON.stringify(payload) });
    const res = await handleClientErrorLog(req, client, "req-1", client);
    assertEquals(res.status, 400);
    assertEquals(await res.json(), { error: "invalid_payload" });
    assertEquals(inserts, 0);
  });
}
