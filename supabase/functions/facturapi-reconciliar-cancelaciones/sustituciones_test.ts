import assert from "node:assert/strict";
import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { cargarSustituciones, reconciliarSustitucion, type SustitucionPendiente } from "./sustituciones.ts";
import { nuevoResumen } from "./reconcile.ts";
import type { ReconcileCtx } from "./ejecutar.ts";

const s: SustitucionPendiente = {
  id: "intento", organization_id: "org", pago_id: "pago", factura_id: "factura", ambiente: "live",
  original: "aa000000-0000-4000-8000-000000000001", sustituto: "bb000000-0000-4000-8000-000000000002",
  proveedor_original: "viejo", proveedor_nuevo: "nuevo", revision: "rev", cancela: "usuario", serie: "P", folio: 42,
};
const comun = { type: "P", livemode: true, organization: "emisor" };
const original = { ...comun, id: "viejo", uuid: s.original, status: "canceled", cancellation_status: "accepted",
  cancellation: { motive: "01", substitutionUUID: s.sustituto.toUpperCase() } };
const nuevo = { ...comun, id: "nuevo", uuid: s.sustituto, status: "valid", cancellation_status: "none", external_id: "SUST:intento" };
const xml = "<Acuse><Folios><UUID>" + s.original + "</UUID></Folios></Acuse>";

function dbCon(fetch: typeof globalThis.fetch) {
  return createClient("https://local.invalid", "prueba", { auth: { persistSession: false, autoRefreshToken: false },
    db: { retry: false }, global: { fetch } });
}

Deno.test("Cola · sólo solicitudes en curso, con ambiente del pago y rotación aun con límite", async () => {
  const pago = { uuid_rep: s.original.toUpperCase(), facturapi_rep_id: "viejo", organization_id: "org",
    ambiente: "sandbox", factura_id: "factura" };
  const filas = ["1", "2", "3"].map(id => ({ ...s, id, pago }));
  const pedidos: URLSearchParams[] = [];
  const db = dbCon((destino, init) => {
    const req = new Request(destino, init);
    const params = new URL(req.url).searchParams;
    pedidos.push(params);
    const desde = Number(params.get("offset"));
    const hasta = desde + Number(params.get("limit"));
    return Promise.resolve(Response.json(filas.slice(desde, hasta), { headers: { "Content-Range": "0-1/3" } }));
  });
  for (const [i, esperado] of [["1", "2"], ["2", "3"], ["3", "1"]].entries()) {
    const lote = await cargarSustituciones(db, 2, i * 1_800_000);
    assert.deepEqual(lote.map(x => x.id), esperado);
    assert(lote.every(x => x.ambiente === "sandbox"));
  }
  filas[0].pago = { ...pago, organization_id: "ajena" };
  assert.deepEqual((await cargarSustituciones(db, 3, 0)).map(x => x.id), ["2", "3"]);
  assert(pedidos.every(p => p.get("fase") === "eq.cancelando" && p.get("pago.rep_cancellation_status") === "eq.none"));
});

async function simular(opts: { previo?: object; siguiente?: object; recibo?: string; carrera?: boolean;
  falla?: boolean; sinConexion?: boolean; sinEmisor?: boolean; observado?: string } = {}) {
  const lecturas: string[] = [];
  const peticiones: Request[] = [];
  const supabase = dbCon((destino, init) => {
    const req = new Request(destino, init);
    peticiones.push(req);
    const ruta = new URL(req.url).pathname;
    if (ruta.endsWith("bitacora_actividad") && req.method === "GET") {
      return Promise.resolve(Response.json(opts.observado ? [{ detalles: { resultado: opts.observado } }] : []));
    }
    if (ruta.endsWith("sustituciones_rep")) {
      if (opts.falla) return Promise.resolve(Response.json({ message: "cambio" }, { status: 400 }));
      return Promise.resolve(Response.json(opts.carrera ? [] : [{ id: s.id }]));
    }
    if (ruta.endsWith("user_roles")) return Promise.resolve(Response.json([]));
    if (ruta.endsWith("organization_members")) return Promise.resolve(Response.json([{ role: "contador" }]));
    return Promise.resolve(Response.json({ Key: "acuse" }));
  });
  const ctx: ReconcileCtx = {
    supabase, ambiente: "live", orgId: "org", apiKey: "prueba", facturapiOrgId: opts.sinEmisor ? null : "emisor",
    resumen: nuevoResumen(), facturapi: { invoices: { retrieve(id) {
      lecturas.push(id);
      if (opts.sinConexion) return Promise.reject(new Error("corte"));
      return Promise.resolve(id === "viejo" ? { ...original, ...opts.previo } : { ...nuevo, ...opts.siguiente });
    } } },
  };
  await reconciliarSustitucion(ctx, s, (url, init) => {
    lecturas.push(new Request(url, init).method + " acuse");
    return Promise.resolve(opts.recibo === "" ? new Response(null, { status: 425 }) : new Response(opts.recibo ?? xml));
  });
  assert(peticiones.every(r => !r.url.includes("/pagos_factura")));
  return { lecturas, peticiones, resumen: ctx.resumen };
}

Deno.test("En espera o con relación incorrecta · una consulta, sólo bitácora, sin canje ni avisos", async () => {
  for (const previo of [{ status: "valid", cancellation_status: "pending" }, { cancellation_status: "verifying" },
    { status: "valid" }, { cancellation: { motive: "02", substitutionUUID: s.sustituto } },
    { cancellation: { motive: "01", substitutionUUID: s.original } }]) {
    const r = await simular({ previo });
    assert.deepEqual(r.lecturas, ["viejo"]);
    assert.equal(r.peticiones.length, 2);
    assert(r.peticiones.every(req => req.url.includes("/bitacora_actividad")));
    assert.equal((await r.peticiones[1].json()).entidad_id, s.id);
    assert.equal(r.resumen.sin_cambio, 1);
  }
  const repetida = await simular({ previo: { status: "valid", cancellation_status: "pending" }, observado: "pending" });
  assert.deepEqual(repetida.peticiones.map(req => req.method), ["GET"]);
  assert.equal(repetida.resumen.sustituciones?.pending, 1);
});

Deno.test("Identidad y disponibilidad · otro CFDI, ambiente, organización o corte dejan la fila para reintento", async () => {
  for (const previo of [{ id: "otro" }, { uuid: s.sustituto }, { type: "I" }, { livemode: false }, { organization: "otra" }]) {
    const r = await simular({ previo });
    assert.equal(r.peticiones.length, 0);
    assert.equal(r.resumen.errores, 1);
  }
  for (const opciones of [{ sinEmisor: true }, { sinConexion: true }, { siguiente: { organization: "otra" } }]) {
    const r = await simular(opciones);
    assert.equal(r.resumen.errores, 1);
    assert.equal(r.peticiones.length, 0);
  }
});

Deno.test("Sin acuse correcto o sustituto vigente · no hay respaldo, canje ni aviso", async () => {
  for (const opciones of [{ recibo: "" }, { recibo: xml.replace(s.original, s.sustituto) },
    { siguiente: { status: "canceled" } }, { siguiente: { cancellation_status: "pending" } }, { siguiente: { external_id: "otro" } }]) {
    const r = await simular(opciones);
    assert.equal(r.resumen.sustituciones?.inconclusa, 1);
    assert(r.peticiones.every(req => req.url.includes("/bitacora_actividad")));
  }
});

Deno.test("Aceptada · respalda, confirma el mismo intento y avisa sólo tras el canje", async () => {
  const r = await simular();
  assert.deepEqual(r.lecturas, ["viejo", "nuevo", "GET acuse"]);
  const [respaldo, cambio, , , aviso] = r.peticiones;
  const ruta = "org/rep/" + s.original.toUpperCase() + "-acuse.xml";
  assert(respaldo.url.endsWith(ruta));
  assert.equal(cambio.method, "PATCH");
  const url = new URL(cambio.url);
  assert.equal(url.pathname, "/rest/v1/sustituciones_rep");
  for (const [campo, valor] of Object.entries({ id: s.id, organization_id: "org", fase: "cancelando", pago_id: s.pago_id,
    original: s.original, sustituto: s.sustituto, revision: "rev", proveedor_original: "viejo", proveedor_nuevo: "nuevo" })) {
    assert.equal(url.searchParams.get(campo), "eq." + valor);
  }
  const datos = await cambio.json();
  assert.deepEqual(datos, { fase: "finalizada", acuse: ruta, cerrado: datos.cerrado });
  assert(datos.cerrado);
  assert(aviso.url.endsWith("notificaciones_internas?on_conflict=id"));
  assert.equal(r.resumen.aceptadas, 1);
});

Deno.test("Datos contradictorios del proveedor no cierran ni rechazan un intento", async () => {
  for (const previo of [{ cancellation_status: "rejected" }, { cancellation: { motive: "01", substitutionUUID: [s.sustituto] } },
    { status: "valid", cancellation_status: "expired", cancellation: { motive: "02" } },
    { status: "valid", cancellation_status: "rejected", cancellation: { substitutionUUID: s.original } }]) {
    const r = await simular({ previo });
    assert.equal(r.resumen.sustituciones?.inconclusa, 1);
    assert(r.peticiones.every(req => req.url.includes("/bitacora_actividad")));
  }
});

Deno.test("Rechazo o vencimiento · sólo cambia la fase, una carrera o bloqueo de BD no genera avisos", async () => {
  for (const estado of ["rejected", "expired"]) {
    const r = await simular({ previo: { status: "valid", cancellation_status: estado } });
    assert.deepEqual(r.lecturas, ["viejo"]);
    assert.deepEqual(await r.peticiones[0].json(), { fase: "rechazada" });
    assert.equal(r.resumen.rechazadas + r.resumen.expiradas, 1);
  }
  for (const opciones of [{ carrera: true }, { falla: true }]) {
    const r = await simular(opciones);
    assert.equal(r.resumen.aceptadas, 0);
    assert.equal(r.peticiones.length, 2);
  }
});
