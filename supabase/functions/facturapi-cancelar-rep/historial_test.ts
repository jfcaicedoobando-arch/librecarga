import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { historialRep } from "./historial.ts";

const original = "AA000000-0000-4000-8000-000000000001";
const vigente = "BB000000-0000-4000-8000-000000000002";
const p = { id: "cc000000-0000-4000-8000-000000000003", organization_id: "empresa", uuid_rep: vigente,
  estado_rep: "Timbrado", rep_cancelado_uuid: original, rep_cancelado_en: null, facturapi_rep_id: "pac", rep_cancellation_status: "none" };
const body = { pago_id: p.id, uuid_actual: vigente, sustitucion: "historial" };
const fila = { original, sustituto: vigente, cerrado: "2026-12-20T12:00:00Z", acuse: "empresa/rep/" + original + "-acuse.xml",
  version: 2, fecha: "2026-08-20", tipoCambio: 17, iva: 16, totalMxn: 1972, ivaMxn: 272, fuente: "dato privado" };
const xml = "<Acuse><Folios><UUID>" + original + "</UUID></Folios></Acuse>";
function simular(registro: unknown = fila, contenido = xml) {
  const filtros: Record<string, string> = {};
  const rutas: string[] = [];
  const q = {
    select(campos: string) {
      assert(!campos.split(",").includes("fiscal"));
      assert(!campos.includes("fuente") && !campos.includes("huellas"));
      return q;
    },
    eq(k: string, v: string) { filtros[k] = v; return q; },
    maybeSingle: () => Promise.resolve({ data: registro, error: null }),
  };
  const storage = { from: () => ({ download: (ruta: string) => {
    rutas.push(ruta);
    return Promise.resolve({ data: new Blob([contenido]), error: null });
  } }) };
  // SAFE-CAST: doble aislado con las dos lecturas que usa el historial.
  const db = { from: () => q, storage } as unknown as SupabaseClient;
  const leer = (extra = {}) => historialRep(db, p, { ...body, ...extra }, (data, status) => Response.json(data, { status }));
  return { leer, filtros, rutas };
}

Deno.test("Historial · exige empresa, cobro, sustituto finalizado y acuse coincidente, sin rutas en la vista", async () => {
  const s = simular();
  const vista = await (await s.leer()).json();
  assertEquals(vista.historial.fiscal.tipoCambio, 17);
  assertEquals(vista.historial.acuseVerificado, true);
  assert(!JSON.stringify(vista).includes("empresa/") && !JSON.stringify(vista).includes("dato privado") && !vista.historial.xml);
  assertEquals(s.filtros, { organization_id: "empresa", pago_id: p.id, sustituto: vigente, proveedor_nuevo: "pac", fase: "finalizada" });
  assertEquals((await (await s.leer({ acuse: true })).json()).historial.xml, xml);
});

Deno.test("Historial · ante otra ruta, UUID, acción ambigua o XML ajeno no entrega el acuse", async () => {
  const s = simular({ ...fila, acuse: "otra/rep/" + original + "-acuse.xml" });
  assertEquals((await (await s.leer({ acuse: true })).json()).historial.acuseVerificado, false);
  assertEquals(s.rutas, []);
  assertEquals((await s.leer({ uuid_actual: original })).status, 409);
  assertEquals((await s.leer({ confirmar: true })).status, 409);
  const ajeno = simular(fila, xml.replace(original, vigente));
  assertEquals((await (await ajeno.leer({ acuse: true })).json()).historial.xml, undefined);
  assertEquals((await (await simular(null).leer()).json()).historial, null);
});

Deno.test("Historial · conserva v1 sin valuación y rechaza un corte v2 incompleto", async () => {
  const anterior = simular({ ...fila, version: null });
  assertEquals((await (await anterior.leer()).json()).historial.fiscal, null);
  assertEquals((await simular({ ...fila, tipoCambio: null }).leer()).status, 409);
});
