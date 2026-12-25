import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { AI_GATEWAY_MODEL } from "../_shared/aiGateway.ts";
import { handler } from "./handler.ts";

const captura = "11111111-1111-4111-8111-111111111111";
const consulta = "22222222-2222-4222-8222-222222222222";
const datos = {
  rfc: "XAXX010101000", nombre: "Empresa de prueba", cp: "01000", regimen_fiscal: "601",
  direccion: "", ciudad: "", estado: "",
};

function request(org?: string) {
  const body = new FormData();
  body.append("file", new File(["%PDF-1.4\n% Synthetic\n%%EOF"], "privado.pdf", { type: "application/pdf" }));
  const headers = new Headers({ Authorization: "Bearer synthetic" });
  if (org) headers.set("x-organization-id", org);
  return new Request("https://mock.invalid/", { method: "POST", headers, body });
}

Deno.test({ name: "CSF de usuario multiempresa exige organización, permisos y ambas cuotas antes de gastar créditos",
  permissions: { net: false, env: "inherit", read: "inherit" }, fn: async () => {
  const original = globalThis.fetch;
  const env: Record<string, string | undefined> = {
    SUPABASE_URL: "https://mock.supabase.test",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    LOVABLE_API_KEY: "test-key",
    SENTRY_DSN: undefined,
    SENTRY_DSN_EDGE: undefined,
  };
  const saved = new Map<string, string | undefined>();
  const quotas: string[] = [];
  const logs: string[] = [];
  let gateway = 0;
  let superAdmin = false;
  let quota: unknown = { ok: true };
  let status = 200;
  const sent: Record<string, unknown>[] = [];
  try {
    for (const [name, value] of Object.entries(env)) {
      saved.set(name, Deno.env.get(name));
      if (value === undefined) Deno.env.delete(name);
      else Deno.env.set(name, value);
    }
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const json = (data: unknown) => Promise.resolve(Response.json(data));
      if (url.pathname === "/auth/v1/user") return json({ id: "persona" });
      if (url.pathname === "/rest/v1/user_roles") return json(superAdmin ? [{ role: "super_admin" }] : []);
      if (url.pathname === "/rest/v1/organization_members") {
        const org = url.searchParams.get("organization_id");
        return json([{ role: org === "eq." + captura ? "contador" : "viewer" }]);
      }
      if (url.pathname === "/rest/v1/rpc/check_ratelimit") {
        quotas.push(JSON.parse(String(init?.body)).p_key);
        return json(quota);
      }
      if (url.pathname === "/rest/v1/app_logs") {
        logs.push(String(init?.body));
        return json([]);
      }
      if (url.hostname === "ai.gateway.lovable.dev") {
        gateway++;
        sent.push(JSON.parse(String(init?.body)));
        if (status === 504) throw new DOMException("slow", "AbortError");
        if (status !== 200) return Promise.resolve(new Response("detalle privado del modelo", { status }));
        return json({
          model: AI_GATEWAY_MODEL,
          choices: [{ finish_reason: "tool_calls", message: { tool_calls: [{
            function: { name: "extraer_datos_csf", arguments: JSON.stringify(datos) },
          }] } }],
        });
      }
      throw new Error("Petición no simulada");
    };
    assertEquals((await handler(request())).status, 400);
    assertEquals((await handler(request("invalida"))).status, 400);
    assertEquals((await handler(request(consulta))).status, 403);
    assertEquals(quotas, []);
    assertEquals(gateway, 0);
    const ok = await handler(request(captura));
    assertEquals(ok.status, 200);
    assertEquals(await ok.json(), datos);
    assertEquals(quotas, ["parse-csf:user:persona", "parse-csf:org:" + captura]);
    assertEquals(sent[0].model, AI_GATEWAY_MODEL);
    assert(!JSON.stringify(sent[0]).includes("privado.pdf"));
    quota = { ok: false, retry_after: 30 };
    assertEquals((await handler(request(captura))).status, 429);
    quota = {};
    assertEquals((await handler(request(captura))).status, 503);
    assertEquals(gateway, 1);
    quota = { ok: true };
    superAdmin = true;
    assertEquals((await handler(request())).status, 400);
    assertEquals((await handler(request(consulta))).status, 200);
    assertEquals(quotas.at(-1), "parse-csf:org:" + consulta);
    for (status of [402, 429, 500, 504]) {
      const response = await handler(request(captura));
      assertEquals(response.status, status === 500 ? 502 : status);
      assert(!(await response.text()).includes("detalle privado"));
    }
    assertEquals(gateway, 6);
    // El logger inicia los INSERT sin bloquear al handler. Dejar que termine
    // el último microtask de Supabase antes de comprobar el mock y restaurar fetch.
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    assert(logs.some(log => log.includes("timeout")));
    assert(!logs.join("").includes("detalle privado"));
    assert(!logs.join("").includes(datos.rfc));
  } finally {
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    globalThis.fetch = original;
    for (const [name, value] of saved) {
      if (value === undefined) Deno.env.delete(name);
      else Deno.env.set(name, value);
    }
  }
} });
