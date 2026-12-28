import assert from "node:assert/strict";
import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { ejecutarPlan, type EjecutarDeps, type ReconcileCtx } from "./ejecutar.ts";
import { cargarPendientes } from "./entrada.ts";
import { planificarTareas } from "./plan.ts";
import type { SustitucionPendiente } from "./sustituciones.ts";

function sustitucion(id: string, org: string): SustitucionPendiente {
  // SAFE-CAST: el planificador y los procesadores falsos sólo consumen identidad y ambiente.
  return { id, organization_id: org, ambiente: "sandbox" } as SustitucionPendiente;
}

const tareas = planificarTareas({
  facturas: [{ id: "f1", organization_id: "a", facturapi_id: "factura", ambiente: "sandbox",
    cancellation_status: "pending", sustituida_por: null }],
  notasCredito: [{ id: "n1", organization_id: "a", facturapi_id: "nota", ambiente: "live", cancellation_status: "pending" }],
  reps: [{ id: "r1", organization_id: "a", facturapi_rep_id: "rep", ambiente: "sandbox", rep_cancellation_status: "pending" }],
  sustituciones: [sustitucion("s1", "a"), sustitucion("s2", "a"), sustitucion("s3", "b")],
});

function simular(turnos: number) {
  const llamadas: string[] = [];
  const clientes: string[] = [];
  const procesar = (familia: string) => (ctx: ReconcileCtx, doc: { id: string }) => {
    llamadas.push([familia, doc.id, ctx.facturapiOrgId].join("/"));
    ctx.resumen.revisadas++;
    return Promise.resolve();
  };
  const deps: EjecutarDeps = {
    supabase: createClient("https://local.invalid", "test", {
      auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: () => assert.fail("No debe consultar BD") },
    }),
    presupuesto: { agotado: () => turnos-- <= 0, restanteMs: () => 0 },
    resolverCliente: (org, ambiente = "live") => {
      const facturapiOrgId = org + "-" + ambiente;
      clientes.push(facturapiOrgId);
      const client = { invoices: { retrieve: () => assert.fail("El plan no consulta al proveedor") } };
      return Promise.resolve({ ok: true, apiKey: "test", ambiente, facturapiOrgId, client });
    },
    procesar: { factura: procesar("factura"), nc: procesar("nc"), rep: procesar("rep"), sustitucion: procesar("sustitucion") },
  };
  return { llamadas, clientes, deps };
}

Deno.test("Plan · la sustitución tiene turno propio y respeta el emisor de cada organización y ambiente", async () => {
  const s = simular(5);
  const resumen = await ejecutarPlan(tareas, s.deps);
  assert.deepEqual(s.clientes, ["a-sandbox", "a-live", "b-sandbox"]);
  assert.deepEqual(s.llamadas, ["factura/f1/a-sandbox", "nc/n1/a-live", "rep/r1/a-sandbox",
    "sustitucion/s1/a-sandbox", "sustitucion/s3/b-sandbox"]);
  assert.equal(resumen.diferidos, 1);
  assert.equal(resumen.revisadas, 5);
  assert.equal(resumen.errores, 0);
});

Deno.test("Plan · el corte anterior a una sustitución deja todo el intento diferido", async () => {
  const s = simular(3);
  const resumen = await ejecutarPlan(tareas, s.deps);
  assert.deepEqual(s.clientes, ["a-sandbox", "a-live"]);
  assert.equal(s.llamadas.length, 3);
  assert.equal(resumen.diferidos, 3);
  assert.equal(resumen.errores, 0);
});

Deno.test("Plan · un fallo al cargar sustituciones conserva las tres colas ordinarias", async () => {
  const db = createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (destino, init) => {
      const tabla = new URL(new Request(destino, init).url).pathname.split("/").at(-1);
      if (tabla === "sustituciones_rep") return Promise.resolve(Response.json({ message: "interno" }, { status: 400 }));
      return Promise.resolve(Response.json([{ id: tabla, organization_id: "a" }]));
    } },
  });
  const pendientes = await cargarPendientes(db);
  assert(pendientes.ok);
  assert.equal(pendientes.errorSustituciones, true);
  assert.deepEqual(planificarTareas(pendientes.data).map(t => t.doc.id), ["facturas", "factura_notas_credito", "pagos_factura"]);
});
