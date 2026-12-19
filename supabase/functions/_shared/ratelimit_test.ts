// @ts-nocheck — Deno runtime.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { corsHeaders } from "./cors.ts";
import { limitarPeticionesPublicas } from "./ratelimit.ts";

function fakeClient(result: { data: unknown; error: { message: string } | null }) {
  return {
    rpc: () => Promise.resolve(result),
  } as unknown as Parameters<typeof limitarPeticionesPublicas>[0];
}

const OPTS = {
  fn: "public-test",
  porIp: { windowSeconds: 60, max: 10 },
  global: { windowSeconds: 60, max: 100 },
};

Deno.test("limitarPeticionesPublicas: 503 incluye corsHeaders y Retry-After", async () => {
  const res = await limitarPeticionesPublicas(
    fakeClient({ data: null, error: { message: "rpc down" } }),
    new Request("https://mock.invalid/"),
    OPTS,
  );
  assertEquals(res?.status, 503);
  assertEquals(res?.headers.get("Retry-After"), "30");
  assertEquals(res?.headers.get("Access-Control-Allow-Origin"), corsHeaders["Access-Control-Allow-Origin"]);
  assertEquals(res?.headers.get("Access-Control-Allow-Headers"), corsHeaders["Access-Control-Allow-Headers"]);
});

Deno.test("limitarPeticionesPublicas: 429 incluye corsHeaders y Retry-After", async () => {
  const res = await limitarPeticionesPublicas(
    fakeClient({ data: { ok: false, retry_after: 45 }, error: null }),
    new Request("https://mock.invalid/"),
    OPTS,
  );
  assertEquals(res?.status, 429);
  assertEquals(res?.headers.get("Retry-After"), "45");
  assertEquals(res?.headers.get("Access-Control-Allow-Origin"), corsHeaders["Access-Control-Allow-Origin"]);
  assertEquals(res?.headers.get("Access-Control-Allow-Methods"), corsHeaders["Access-Control-Allow-Methods"]);
});
