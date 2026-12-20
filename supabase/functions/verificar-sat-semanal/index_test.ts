// @ts-nocheck — Deno runtime.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

const SUPABASE_URL = "https://mock.supabase.test";
const CRON_SECRET = "super-secret-cron-token";

async function loadHandler(): Promise<(req: Request) => Promise<Response>> {
  const originalServe = Deno.serve;
  let captured: ((req: Request) => Promise<Response>) | null = null;
  (Deno as { serve: unknown }).serve = (handler: (req: Request) => Promise<Response>) => {
    captured = handler;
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

const jsonRes = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

const SOAP_CANCELADO = `<s:Envelope><s:Body><ConsultaResponse><ConsultaResult>
  <a:CodigoEstatus>S - Comprobante obtenido satisfactoriamente.</a:CodigoEstatus>
  <a:Estado>Cancelado</a:Estado>
  <a:EstatusCancelacion>Cancelado sin aceptación</a:EstatusCancelacion>
  <a:EsCancelable>No cancelable</a:EsCancelable>
</ConsultaResult></ConsultaResponse></s:Body></s:Envelope>`;

async function withMockedRuntime(
  opts: {
    env?: Record<string, string | undefined>;
    fetchHandler: (url: URL, init?: RequestInit) => Response | Promise<Response>;
  },
  fn: (handler: (req: Request) => Promise<Response>) => Promise<void>,
) {
  const originalFetch = globalThis.fetch;
  const originalTimeout = globalThis.setTimeout;
  const originalInterval = globalThis.setInterval;
  const timeouts = new Set<ReturnType<typeof setTimeout>>();
  const intervals = new Set<ReturnType<typeof setInterval>>();

  globalThis.setTimeout = ((...args: Parameters<typeof setTimeout>) => {
    const id = originalTimeout(...args);
    timeouts.add(id);
    return id;
  }) as typeof setTimeout;
  globalThis.setInterval = ((...args: Parameters<typeof setInterval>) => {
    const id = originalInterval(...args);
    intervals.add(id);
    return id;
  }) as typeof setInterval;

  const baseEnv: Record<string, string | undefined> = {
    SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    CRON_SECRET,
    SENTRY_DSN: undefined,
    ...opts.env,
  };
  const prevEnv = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(baseEnv)) {
    prevEnv.set(k, Deno.env.get(k));
    if (v === undefined) Deno.env.delete(k);
    else Deno.env.set(k, v);
  }

  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    return await opts.fetchHandler(url, init);
  };

  try {
    const handler = await loadHandler();
    await fn(handler);
  } finally {
    await new Promise((r) => originalTimeout(r, 0));
    for (const id of intervals) clearInterval(id);
    for (const id of timeouts) clearTimeout(id);
    globalThis.setTimeout = originalTimeout;
    globalThis.setInterval = originalInterval;
    globalThis.fetch = originalFetch;
    for (const [k, v] of prevEnv.entries()) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  }
}

Deno.test("verificar-sat-semanal: OPTIONS y GET responden 200 y 405", async () => {
  await withMockedRuntime({
    fetchHandler: () => { throw new Error("unexpected fetch"); },
  }, async (handler) => {
    const opt = await handler(new Request("https://mock.invalid/", { method: "OPTIONS" }));
    assertEquals(opt.status, 200);

    const get = await handler(new Request("https://mock.invalid/", { method: "GET" }));
    assertEquals(get.status, 405);
    assertEquals((await get.json()).error, "method_not_allowed");
  });
});

Deno.test("verificar-sat-semanal: sin X-Cron-Secret válido responde 401", async () => {
  await withMockedRuntime({
    fetchHandler: () => { throw new Error("unexpected fetch"); },
  }, async (handler) => {
    const bad = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { "X-Cron-Secret": "wrong-secret" },
    }));
    assertEquals(bad.status, 401);
    assertEquals((await bad.json()).error, "unauthorized");
  });
});

Deno.test("verificar-sat-semanal: lock ocupado omite corrida sin consultar organizaciones", async () => {
  let loteLlamado = false;
  await withMockedRuntime({
    fetchHandler: (url) => {
      if (url.pathname === "/rest/v1/rpc/cron_try_lock") return jsonRes(false);
      if (url.pathname === "/rest/v1/rpc/seleccionar_lote_sat_semanal") {
        loteLlamado = true;
        return jsonRes([]);
      }
      throw new Error(`Unexpected fetch: ${url.href}`);
    },
  }, async (handler) => {
    const res = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { "X-Cron-Secret": CRON_SECRET },
    }));
    assertEquals(res.status, 200);
    assertEquals(await res.json(), { ok: true, skipped: "locked" });
    assertEquals(loteLlamado, false);
  });
});

Deno.test("verificar-sat-semanal: error en seleccionar_lote_sat_semanal responde 500 y libera lock", async () => {
  let lockLiberado = false;
  await withMockedRuntime({
    fetchHandler: (url) => {
      if (url.pathname === "/rest/v1/rpc/cron_try_lock") return jsonRes(true);
      if (url.pathname === "/rest/v1/rpc/seleccionar_lote_sat_semanal") {
        return jsonRes({ message: "rpc boom" }, 500);
      }
      if (url.pathname === "/rest/v1/rpc/cron_unlock") {
        lockLiberado = true;
        return jsonRes(null);
      }
      throw new Error(`Unexpected fetch: ${url.href}`);
    },
  }, async (handler) => {
    const res = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { "X-Cron-Secret": CRON_SECRET },
    }));
    assertEquals(res.status, 500);
    assertEquals((await res.json()).error, "query_failed");
    assertEquals(lockLiberado, true);
  });
});

const FACTURA_CANCELADA = [{
  id: "fac-cancelada", folio_interno: "F-999", folio_proveedor: "FP-999",
  proveedor_nombre: "Proveedor Cancelado", rfc_proveedor: "CCC010101CCC",
  uuid_fiscal: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", total: 500, estado: "pendiente",
}];

Deno.test("verificar-sat-semanal: procesa lote semanal, notifica canceladas y libera lock", async () => {
  let lockLiberado = false;
  let avisosLlamado = false;
  const routes: Record<string, (url: URL, method: string) => Response> = {
    "/rest/v1/rpc/cron_try_lock": () => jsonRes(true),
    "/rest/v1/rpc/cron_unlock": () => { lockLiberado = true; return jsonRes(null); },
    "/rest/v1/rpc/seleccionar_lote_sat_semanal": () => jsonRes([{ organization_id: "org-sin-rfc" }, { organization_id: "org-ok" }]),
    "/rest/v1/organizations": (url) => jsonRes([{ rfc: url.search.includes("org-ok") ? "AAA010101AAA" : null }]),
    "/rest/v1/proveedor_facturas": (_url, method) => jsonRes(method === "PATCH" ? [] : FACTURA_CANCELADA),
    "/rest/v1/rpc/notificar_uuid_cancelado_sat": () => { avisosLlamado = true; return jsonRes(2); },
  };
  await withMockedRuntime({
    fetchHandler: (url, init) => {
      if (url.hostname === "consultaqr.facturaelectronica.sat.gob.mx") {
        return new Response(SOAP_CANCELADO, { status: 200, headers: { "Content-Type": "text/xml" } });
      }
      const route = routes[url.pathname];
      if (route) return route(url, init?.method ?? "GET");
      throw new Error(`Unexpected fetch: ${init?.method ?? "GET"} ${url.href}`);
    },
  }, async (handler) => {
    const res = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { "X-Cron-Secret": CRON_SECRET },
    }));
    assertEquals(res.status, 502);
    const body = await res.json();
    assertEquals(body.error, "partial_orgs_failed");
    assertEquals(body.organizaciones, 2);
    assertEquals(body.fallidas, 1);
    assertEquals(body.procesadas, 1);
    assertEquals(body.canceladas, 1);
    assertEquals(body.avisos, 2);
    assertEquals(body.detalle[0].error, "rfc_organizacion_faltante");
    assertEquals(body.detalle[1].canceladas, 1);
    assertEquals(avisosLlamado, true);
    assertEquals(lockLiberado, true);
  });
});

Deno.test("verificar-sat-semanal: si todas las orgs fallan devuelve 502 con resumen estructurado", async () => {
  const routes: Record<string, () => Response> = {
    "/rest/v1/rpc/cron_try_lock": () => jsonRes(true),
    "/rest/v1/rpc/cron_unlock": () => jsonRes(null),
    "/rest/v1/rpc/seleccionar_lote_sat_semanal": () => jsonRes([{ organization_id: "org-a" }, { organization_id: "org-b" }]),
    "/rest/v1/organizations": () => jsonRes([{ rfc: null }]),
  };
  await withMockedRuntime({
    fetchHandler: (url) => {
      const route = routes[url.pathname];
      if (route) return route();
      throw new Error(`Unexpected fetch: ${url.href}`);
    },
  }, async (handler) => {
    const res = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { "X-Cron-Secret": CRON_SECRET },
    }));
    assertEquals(res.status, 502);
    const body = await res.json();
    assertEquals(body.error, "all_orgs_failed");
    assertEquals([body.organizaciones, body.fallidas, body.procesadas], [2, 2, 0]);
    assertEquals(body.detalle.length, 2);
  });
});
