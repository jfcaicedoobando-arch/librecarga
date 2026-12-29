import assert from "node:assert/strict";
import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { avisarSustitucion } from "./avisoSustitucion.ts";

const s = {
  id: "aa000000-0000-4000-8000-000000000001",
  organization_id: "00000000-0000-0000-0000-000000000001",
  cancela: "bb000000-0000-4000-8000-000000000002",
  factura_id: "cc000000-0000-4000-8000-000000000003",
  pago_id: "dd000000-0000-4000-8000-000000000004",
  actor: "otro-usuario",
  serie: "P",
  folio: 42,
};
const miembro = { role: "admin_org" };
type Fallo = "membresia" | "notificacion" | "red";

function simular(miembros = [miembro], fallo?: Fallo, superAdmin = false) {
  const solicitudes: Request[] = [];
  const db = createClient("https://local.invalid", "prueba", {
    db: { retry: false },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (destino, init) => {
      const req = new Request(destino, init);
      solicitudes.push(req);
      if (new URL(req.url).pathname.endsWith("/user_roles")) {
        return Promise.resolve(Response.json(superAdmin ? [{ role: "super_admin" }] : []));
      }
      const lectura = new URL(req.url).pathname.endsWith("/organization_members");
      if (fallo === "red") throw new Error("detalle privado");
      if (fallo === (lectura ? "membresia" : "notificacion")) {
        return Promise.resolve(Response.json({ message: "detalle privado" }, { status: 400 }));
      }
      return Promise.resolve(lectura ? Response.json(miembros) : new Response(null, { status: 201 }));
    } },
  });
  return { solicitudes, db };
}

Deno.test("Campana REP · un aviso por sustitución sólo para quien solicitó cancelar en esa organización", async () => {
  const { db, solicitudes } = simular();
  await avisarSustitucion(db, s, "accepted");
  await avisarSustitucion(db, s, "accepted");
  assert.equal(solicitudes.length, 6);
  for (const i of [1, 4]) {
    const global = new URL(solicitudes[i - 1].url);
    assert.equal(global.searchParams.get("user_id"), "eq." + s.cancela);
    assert.equal(global.searchParams.get("role"), "eq.super_admin");
    const consulta = new URL(solicitudes[i].url);
    assert.equal(solicitudes[i].method, "GET");
    assert.equal(consulta.pathname, "/rest/v1/organization_members");
    assert.equal(consulta.searchParams.get("organization_id"), "eq." + s.organization_id);
    assert.equal(consulta.searchParams.get("user_id"), "eq." + s.cancela);
    const req = solicitudes[i + 1];
    const envio = new URL(req.url);
    assert.equal(req.method, "POST");
    assert.equal(envio.pathname, "/rest/v1/notificaciones_internas");
    assert.equal(envio.searchParams.get("on_conflict"), "id");
    assert.match(req.headers.get("prefer") ?? "", /resolution=ignore-duplicates/);
    assert.deepEqual(await req.json(), {
      id: s.id, organization_id: s.organization_id, usuario_id: s.cancela,
      tipo: "sustitucion_rep", titulo: "Sustitución de REP completada",
      mensaje: "El REP P42 sustituyó al original. Se conservaron el cobro y su conciliación.",
      enlace: `/facturacion/${s.factura_id}?tab=cobros#cobro-${s.pago_id}`,
      entidad_tipo: "sustitucion_rep", entidad_id: s.id,
    });
  }
});

Deno.test("Campana REP · distingue rechazo de vencimiento sin sugerir volver a timbrar", async () => {
  for (const resultado of ["rejected", "expired"] as const) {
    const { db, solicitudes } = simular();
    await avisarSustitucion(db, { ...s, serie: null }, resultado);
    const aviso = await solicitudes[2].json();
    assert.match(aviso.titulo, resultado === "rejected" ? /rechazada/ : /Venció/);
    assert.match(aviso.mensaje, /REP 42.*No vuelvas a timbrar/);
    assert.equal(aviso.usuario_id, s.cancela);
  }
});

Deno.test("Campana REP · exige el permiso vigente de cobranza fiscal", async () => {
  for (const filas of [[], [{ role: "operador" }]]) {
    const { db, solicitudes } = simular(filas);
    await avisarSustitucion(db, s, "accepted");
    assert.equal(solicitudes.length, 2);
    assert(solicitudes.every(req => req.method === "GET"));
  }
  const { db, solicitudes } = simular([], undefined, true);
  await avisarSustitucion(db, s, "accepted");
  assert.equal((await solicitudes[1].json()).usuario_id, s.cancela);
});

Deno.test("Campana REP · los fallos quedan aislados y no registran datos privados", async () => {
  const registro: unknown[][] = [];
  const anterior = console.error;
  try {
    console.error = (...args: unknown[]) => { registro.push(args); };
    for (const fallo of ["membresia", "notificacion", "red"] as const) {
      const { db, solicitudes } = simular([miembro], fallo);
      await avisarSustitucion(db, s, "expired");
      assert.equal(solicitudes.some(req => req.method === "POST"), fallo === "notificacion");
    }
  } finally {
    console.error = anterior;
  }
  const avisos = registro.filter(r => r[0] === "[reconciliar-cancelaciones] fallo_aviso_sustitucion_rep");
  assert.deepEqual(avisos.map(r => r[1]), ["membresia", "notificacion", "membresia"]
    .map(etapa => ({ etapa, resultado: "expired" })));
  for (const privado of ["detalle privado", s.cancela, s.pago_id, s.factura_id, s.organization_id]) {
    assert(!JSON.stringify(registro).includes(privado));
  }
});
