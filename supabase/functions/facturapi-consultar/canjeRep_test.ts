import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { reconciliarRepCancelado } from "./verificacion.ts";
import { original, nuevo } from "../_shared/repSustitucion.fixture.ts";

const p = { id: "pago", uuid_rep: original, facturapi_rep_id: "remoto", facturapi_rep_pendiente_id: null,
  serie_rep: "P", folio_rep: 1, fecha_pago: "2026-08-14", monto: 116, moneda: "USD", estado_rep: "Timbrado",
  rep_cancellation_status: "none" };
Deno.test("una consulta tardía del original no cancela al sustituto ni genera actividad duplicada", async () => {
  let uuid = nuevo, proveedor = "sustituto", estado = "none", bitacora = 0;
  const db = createClient("http://127.0.0.1:54321", "ficticio", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (input, init) => {
      const r = new Request(input, init);
      const url = new URL(r.url);
      if (url.pathname === "/rest/v1/bitacora_actividad") {
        bitacora++;
        return new Response(null, { status: 201 });
      }
      assertEquals([r.method, url.pathname], ["PATCH", "/rest/v1/pagos_factura"]);
      const condiciones = { id: p.id, organization_id: "org", uuid_rep: uuid, facturapi_rep_id: proveedor, rep_cancellation_status: estado };
      for (const [k,v] of Object.entries(condiciones)) {
        if (url.searchParams.get(k) !== "eq." + v) return Response.json([]);
      }
      estado = (await r.json()).rep_cancellation_status;
      return Response.json([{ id: p.id }]);
    } } });
  const notificacion = () => reconciliarRepCancelado(db, { p, organizationId: "org", estatusSat: "Cancelado",
    remoto: { status: "canceled", cancellation_status: "accepted" } });
  assertEquals(await notificacion(), false);
  assertEquals([estado, bitacora], ["none", 0]);
  uuid = original;
  proveedor = "remoto";
  assertEquals(await notificacion(), true);
  assertEquals(await notificacion(), false);
  assertEquals([estado, bitacora], ["accepted", 1]);
});
