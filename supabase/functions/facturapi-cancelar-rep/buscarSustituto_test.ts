import assert from "node:assert/strict";
import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { buscarSustituto } from "./buscarSustituto.ts";

const org = "00000000-0000-0000-0000-000000000001";
const factura = "aa000000-0000-4000-8000-000000000001";
const original = "bb000000-0000-4000-8000-000000000002";
const pago = "cc000000-0000-4000-8000-000000000003";
const sustituto = "dd000000-0000-4000-8000-000000000004";
const body = { sustitucion: "buscar_sustituto", organization_id: org, termino: " p-187 " };
const registro = {
  pago_id: pago, organization_id: org, original, sustituto, fase: "cancelando", serie: "P", folio: 187,
  proveedor_original: "pac1", proveedor_nuevo: "pac2", fiscal: { referencia: "privada" },
};
const visible = {
  id: pago, organization_id: org, uuid_rep: original.toUpperCase(), facturapi_rep_id: "pac1",
  factura: { id: factura, organization_id: org, numero: "F1034" },
};
const resultado = {
  pago_id: pago, factura_id: factura, factura_numero: "F1034", folio: "P187", original: original.toUpperCase(),
  sustituto: sustituto.toUpperCase(), fase: registro.fase,
};
interface Escenario {
  rol?: string; scope?: string; datos?: unknown[]; total?: number; pagos?: unknown[]; totalPagos?: number; error?: string;
}

function simular({
  rol = "contador", scope = org, datos = [registro], total = datos.length,
  pagos = [visible], totalPagos = pagos.length, error,
}: Escenario = {}) {
  const llamadas: string[] = [];
  const consultas = new Map<string, URLSearchParams>();
  const lista = (filas: unknown[], n: number) => Response.json(filas, {
    headers: { "Content-Range": (filas.length ? "0-" + (filas.length - 1) : "*") + "/" + n },
  });
  const cliente = (nombre: string) => createClient("https://local.invalid", "prueba", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (destino, init) => {
      const req = new Request(destino, init);
      const url = new URL(req.url);
      const tabla = url.pathname.replace("/rest/v1/", "");
      llamadas.push([nombre, req.method, tabla].join(" "));
      consultas.set(tabla, url.searchParams);
      if (error === tabla) return Promise.resolve(Response.json({ message: "dato interno" }, { status: 400 }));
      switch (tabla) {
        case "rpc/org_scope": return Promise.resolve(Response.json(scope));
        case "user_roles": return Promise.resolve(Response.json([]));
        case "organization_members": return Promise.resolve(Response.json([{ role: rol }]));
        case "sustituciones_rep": return Promise.resolve(lista(datos, total));
        case "pagos_factura": return Promise.resolve(lista(pagos, totalPagos));
        default: throw new Error("Operación inesperada");
      }
    } },
  });
  const auth = { userId: "usuario", anonClient: cliente("jwt"), adminClient: cliente("admin") };
  const leer = (entrada: unknown = body) => buscarSustituto(auth, entrada, (data, status) => Response.json(data, { status }));
  return { leer, llamadas, consultas };
}

Deno.test("Buscar sustituto · valida la clave exacta en la empresa activa y sólo devuelve el cobro visible", async () => {
  const s = simular();
  const respuesta = await s.leer();
  assert.equal(respuesta.status, 200);
  assert.deepEqual(await respuesta.json(), { organization_id: org, termino: "P187", coincidencias: [resultado] });
  assert.deepEqual(s.llamadas, ["jwt POST rpc/org_scope", "admin GET user_roles", "admin GET organization_members",
    "admin GET sustituciones_rep", "jwt GET pagos_factura"]);
  assert.equal(s.consultas.get("organization_members")?.get("organization_id"), "eq." + org);
  assert.deepEqual(Object.fromEntries(s.consultas.get("sustituciones_rep")!), {
    select: "pago_id,organization_id,original,sustituto,proveedor_original,proveedor_nuevo,fase,serie,folio",
    organization_id: "eq." + org, fase: "in.(emitido,cancelando,rechazada)", timbrado: "not.is.null", cerrado: "is.null",
    limit: "5", serie: "ilike.P", folio: "eq.187",
  });
  assert.deepEqual(Object.fromEntries(s.consultas.get("pagos_factura")!), {
    select: "id,organization_id,uuid_rep,facturapi_rep_id,factura:facturas!inner(id,organization_id,numero)",
    id: "in.(" + pago + ")", organization_id: "eq." + org, deleted_at: "is.null", estado_rep: "eq.Timbrado",
    rep_cancellation_status: "eq.none", rep_cancelado_en: "is.null", "factura.organization_id": "eq." + org,
    "factura.deleted_at": "is.null", limit: "5",
  });
});

Deno.test("Buscar sustituto · por UUID del nuevo y por serie y folio sin guion", async () => {
  for (const fase of ["emitido", "cancelando", "rechazada"]) {
    const s = simular({ datos: [{ ...registro, fase }] });
    const respuesta = await s.leer({ ...body, termino: sustituto });
    assert.deepEqual(await respuesta.json(), {
      organization_id: org, termino: sustituto.toUpperCase(), coincidencias: [{ ...resultado, fase }],
    });
    assert.equal(s.consultas.get("sustituciones_rep")?.get("sustituto"), "eq." + sustituto.toUpperCase());
    assert(!s.consultas.get("sustituciones_rep")?.has("folio"));
  }
  const s = simular({ datos: [{ ...registro, serie: "abc" }] });
  const r = await s.leer({ ...body, termino: "ABC187" });
  assert.equal((await r.json()).coincidencias[0].folio, "ABC187");
});

Deno.test("Buscar sustituto · rechaza entradas parciales, filtros, acciones mezcladas y ámbitos no autorizados", async () => {
  const s = simular();
  for (const termino of [null, 187, "", "P", "187", "P0", "P0187", "P2147483648", "P_187", "%187", "P*187", "abc-123-x",
    "P187,otro.eq.1", sustituto.slice(0, -1)]) {
    assert.equal((await s.leer({ ...body, termino })).status, 400);
  }
  for (const extra of [{ pago_id: pago }, { motivo: "01" }, { confirmar: true }, { organization_id: "otra" }, { propuestaMcp: pago }]) {
    assert.equal((await s.leer({ ...body, ...extra })).status, 400);
  }
  assert.deepEqual(s.llamadas, []);
  for (const escenario of [{ scope: factura }, { rol: "operador" }]) {
    const caso = simular(escenario);
    assert.equal((await caso.leer()).status, 403);
    assert(!caso.consultas.has("sustituciones_rep"));
  }
});

Deno.test("Buscar sustituto · acceso denegado al pago o factura equivale a una búsqueda vacía y el exceso se rechaza", async () => {
  for (const escenario of [{ datos: [] }, { pagos: [] }]) {
    const r = await simular(escenario).leer();
    assert.deepEqual(await r.json(), { organization_id: org, termino: "P187", coincidencias: [] });
  }
  const s = simular({ total: 6 });
  const r = await s.leer();
  assert.equal(r.status, 409);
  assert.equal((await r.json()).error, "buscar_sustituto_ambiguo");
  assert(!s.consultas.has("pagos_factura"));
});

Deno.test("Buscar sustituto · el mismo folio en varios cobros muestra exclusivamente las coincidencias visibles", async () => {
  const otroPago = "cc000000-0000-4000-8000-000000000004";
  const otroUuid = "dd000000-0000-4000-8000-000000000005";
  const s = simular({ datos: [{ ...registro, pago_id: otroPago, sustituto: otroUuid }, registro] });
  const r = await s.leer();
  assert.deepEqual(await r.json(), { organization_id: org, termino: "P187", coincidencias: [resultado] });
  assert.equal(s.consultas.get("pagos_factura")?.get("id"), "in.(" + otroPago + "," + pago + ")");
  assert.equal(s.llamadas.filter(c => c === "jwt GET pagos_factura").length, 1);
});

Deno.test("Buscar sustituto · falla cerrado ante errores, datos parciales o sustituciones obsoletas", async () => {
  for (const escenario of [
    { error: "rpc/org_scope" }, { error: "sustituciones_rep" }, { error: "pagos_factura" }, { total: 2 }, { totalPagos: 2 },
    { datos: [registro, registro] }, { datos: [{ ...registro, organization_id: factura }] },
    { datos: [{ ...registro, fase: "emitiendo" }] }, { datos: [{ ...registro, fase: "finalizada" }] },
    { datos: [{ ...registro, original: factura }] }, { datos: [{ ...registro, proveedor_original: "otro" }] },
    { datos: [{ ...registro, proveedor_nuevo: null }] }, { datos: [{ ...registro, folio: 188 }] },
    { pagos: [{ ...visible, id: factura }] }, { pagos: [{ ...visible, organization_id: factura }] },
    { pagos: [{ ...visible, factura: { ...visible.factura, organization_id: factura } }] },
  ]) {
    const r = await simular(escenario).leer();
    assert.equal(r.status, 503);
    assert.deepEqual(await r.json(), { error: "buscar_sustituto", message: "No se pudo comprobar el REP sustituto." });
  }
});

Deno.test("Buscar sustituto · el handler termina la lectura antes de contactar al PAC o reservar el pago", async () => {
  const codigo = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  const rama = codigo.indexOf('if (body.sustitucion === "buscar_sustituto") return buscarSustituto(auth, body, json);');
  assert(rama > codigo.indexOf("await authenticateOrRespond(req, json)"));
  assert(rama < codigo.indexOf("await cargarPagoYAutorizar("));
  assert(rama < codigo.indexOf("await getFacturapiClient("));
});
