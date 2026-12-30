import assert from "node:assert/strict";
import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { estadosRep } from "./estados.ts";

const org = "00000000-0000-0000-0000-000000000001";
const factura = "aa000000-0000-4000-8000-000000000001";
const original = "bb000000-0000-4000-8000-000000000002";
const pago = "cc000000-0000-4000-8000-000000000003";
const body = { sustitucion: "estados", organization_id: org, factura_id: factura };
const fila = {
  pago_id: pago, original, sustituto: null, fase: "emitiendo", serie: null, folio: null, proveedor_original: "pac",
  pago: { uuid_rep: original.toUpperCase(), facturapi_rep_id: "pac" }, fiscal: { referencia: "privada" },
};
interface Escenario {
  rol?: string; scope?: string; oculta?: boolean; datos?: unknown[]; total?: number; error?: boolean;
}

// Ejercita los filtros que enviaría el cliente PostgREST sin abrir conexiones.
function simular({ rol = "contador", scope = org, oculta, datos = [fila], total = datos.length, error }: Escenario = {}) {
  const llamadas: string[] = [];
  const consultas = new Map<string, URLSearchParams>();
  const cliente = (nombre: string) => createClient("https://local.invalid", "prueba", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (destino, init) => {
      const req = new Request(destino, init);
      const url = new URL(req.url);
      const tabla = url.pathname.replace("/rest/v1/", "");
      llamadas.push([nombre, req.method, tabla].join(" "));
      consultas.set(tabla, url.searchParams);
      switch (tabla) {
        case "rpc/org_scope":
          assert.deepEqual(await req.json(), {});
          return Response.json(scope);
        case "user_roles": return Response.json([]);
        case "organization_members": return Response.json([{ role: rol }]);
        case "facturas": return Response.json(oculta ? [] : [{ id: factura }]);
        case "sustituciones_rep": {
          if (error) return Response.json({ message: "dato interno" }, { status: 400 });
          const rango = datos.length ? "0-" + (datos.length - 1) : "*";
          return Response.json(datos, { headers: { "Content-Range": rango + "/" + total } });
        }
        default: return new Response(null, { status: 400 });
      }
    } },
  });
  const auth = { userId: "usuario", anonClient: cliente("jwt"), adminClient: cliente("admin") };
  const leer = (entrada: unknown = body) => estadosRep(auth, entrada, (data, status) => Response.json(data, { status }));
  return { leer, llamadas, consultas };
}

Deno.test("Estados REP · una lectura por factura, sólo fases abiertas vinculadas al mismo cobro", async () => {
  const pago2 = "dd000000-0000-4000-8000-000000000004";
  const original2 = "ee000000-0000-4000-8000-000000000005";
  const s = simular({ datos: [fila, { ...fila, pago_id: pago2, fase: "emitido", serie: "P", folio: 187,
    original: original2, sustituto: factura, pago: { uuid_rep: original2, facturapi_rep_id: "pac2" }, proveedor_original: "pac2" }] });
  const resultado = await s.leer();
  assert.equal(resultado.status, 200);
  assert.deepEqual(await resultado.json(), { organization_id: org, factura_id: factura, estados: [
    { pago_id: pago, original: original.toUpperCase(), sustituto: null, fase: "emitiendo", folio: null },
    { pago_id: pago2, original: original2.toUpperCase(), sustituto: factura.toUpperCase(), fase: "emitido", folio: "P187" },
  ] });
  assert.deepEqual(s.llamadas, ["jwt POST rpc/org_scope", "admin GET user_roles", "admin GET organization_members",
    "jwt GET facturas", "admin GET sustituciones_rep"]);
  assert.equal(s.consultas.get("organization_members")?.get("organization_id"), "eq." + org);
  assert.deepEqual(Object.fromEntries(s.consultas.get("facturas")!), {
    select: "id", id: "eq." + factura, organization_id: "eq." + org, deleted_at: "is.null",
  });
  const filtros = Object.fromEntries(s.consultas.get("sustituciones_rep")!);
  assert.deepEqual(filtros, {
    select: "pago_id,original,sustituto,fase,serie,folio,proveedor_original,pago:pagos_factura!inner(uuid_rep,facturapi_rep_id)",
    organization_id: "eq." + org, fase: "in.(emitiendo,emitido,cancelando,rechazada)",
    "pago.organization_id": "eq." + org, "pago.factura_id": "eq." + factura, "pago.estado_rep": "eq.Timbrado",
    "pago.rep_cancellation_status": "eq.none", "pago.rep_cancelado_en": "is.null", "pago.deleted_at": "is.null",
  });
});

Deno.test("Estados REP · rechaza acciones mezcladas, otro ámbito, rol no fiscal o factura no visible", async () => {
  const s = simular();
  for (const extra of [{ motivo: "01" }, { pago_id: pago }, { confirmar: true }, { factura_id: "otro" }]) {
    assert.equal((await s.leer({ ...body, ...extra })).status, 400);
  }
  assert.deepEqual(s.llamadas, []);
  for (const escenario of [{ scope: factura }, { rol: "operador" }, { oculta: true }]) {
    const caso = simular(escenario);
    assert.equal((await caso.leer()).status, escenario.oculta ? 404 : 403);
    assert(!caso.consultas.has("sustituciones_rep"));
  }
});

Deno.test("Estados REP · distingue sin sustitución de respuesta parcial, error o REP desactualizado", async () => {
  assert.deepEqual(await (await simular({ datos: [] }).leer()).json(), { organization_id: org, factura_id: factura, estados: [] });
  for (const escenario of [
    { error: true }, { total: 2 }, { datos: [{ ...fila, original: factura }] },
    { datos: [{ ...fila, proveedor_original: "otro" }] }, { datos: [{ ...fila, fase: "finalizada" }] },
  ]) {
    const respuesta = await simular(escenario).leer();
    assert.equal(respuesta.status, 503);
    assert.equal((await respuesta.json()).error, "estados_rep");
  }
});
