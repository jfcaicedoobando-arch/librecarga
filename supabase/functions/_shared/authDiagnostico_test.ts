import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { verificarUsuario } from "./auth.ts";
import type { Logger } from "./logger.ts";

function fixture(status: number, recover = false) {
  let calls = 0;
  const warnings: unknown[] = [];
  const client = { auth: { getUser: async () => {
    calls++;
    return recover && calls === 2 ? { data: { user: { id: "verified" } }, error: null }
      : { data: { user: null }, error: { status, message: "Bearer secret-token private@example.test" } };
  } } };
  const log: Logger = { warn: (_msg, ctx) => { warnings.push(ctx); },
    info: () => {}, error: () => {}, finish: () => {}, setUserId: () => {} };
  return { client: client as never, log, warnings, calls: () => calls };
}

Deno.test("auth 503 conserva causa segura tras dos intentos", async () => {
  const f = fixture(503);
  const error = await assertRejects(() => verificarUsuario(f.client, "secret-token", f.log), Error, "503:");
  assertEquals(f.calls(), 2);
  assertEquals(error.cause, { auth_status: 503, auth_reason: "auth_service", attempts: 2 });
  assertEquals(f.warnings, [{ status_code: 503, payload: error.cause }]);
  assertEquals(JSON.stringify([f.warnings, error.cause]).includes("secret-token"), false);
  assertEquals(JSON.stringify(f.warnings).includes("private@example.test"), false);
});

for (const status of [401, 403]) {
  Deno.test(`auth ${status} sigue rechazando el token sin reintentar`, async () => {
    const f = fixture(status);
    await assertRejects(() => verificarUsuario(f.client, "secret-token", f.log), Error, "401:Token inválido");
    assertEquals(f.calls(), 1);
    assertEquals(f.warnings.length, 0);
  });
}

Deno.test("auth transitoria recuperada conserva usuario verificado", async () => {
  const f = fixture(503, true);
  assertEquals(await verificarUsuario(f.client, "secret-token", f.log), { userId: "verified", email: undefined });
  assertEquals(f.calls(), 2);
  assertEquals(f.warnings.length, 0);
});

Deno.test("auth falla de red reintenta y conserva diagnóstico seguro", async () => {
  let calls = 0;
  const client = { auth: { getUser: () => {
    calls++;
    return Promise.reject(new TypeError("Failed to fetch Bearer secret-token"));
  } } };
  const error = await assertRejects(() => verificarUsuario(client as never, "secret-token"), Error, "503:");
  assertEquals(calls, 2);
  assertEquals(error.cause, { auth_status: null, auth_reason: "network", attempts: 2 });
});