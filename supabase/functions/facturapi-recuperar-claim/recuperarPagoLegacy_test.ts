import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import type { FacturapiAmbiente } from "../_shared/facturapiAuth.ts";
import type { getFacturapiClient } from "../_shared/facturapiClient.ts";
import { jsonResponse } from "../_shared/response.ts";
import { resolverClientePagoLegacy, verificarFacturaOrigenPagoLegacy } from "./recuperar.pago.ts";

const pago = { factura_id: "factura-1", organization_id: "org-1" };
const factura = {
  organization_id: "org-1",
  cliente_id: "cliente-1",
  ambiente: "live" as string | null,
  facturapi_id: "factura-remota",
  uuid_fiscal: "E9453AFE-5A81-440B-9635-069185210918",
};

function fuenteFactura(data: typeof factura | null, error: unknown = null) {
  const filtros: Array<[string, unknown]> = [];
  const query = {
    select() { return this; },
    eq(key: string, value: unknown) { filtros.push([key, value]); return this; },
    is(key: string, value: unknown) { filtros.push([key, value]); return this; },
    async maybeSingle() { return { data, error }; },
  };
  // SAFE-CAST: doble de prueba aislado para el único SELECT del helper.
  const supabase = { from: (table: string) => {
    assertEquals(table, "facturas");
    return query;
  } } as unknown as SupabaseClient;
  return { supabase, filtros };
}

function credenciales(ambienteRespuesta?: FacturapiAmbiente) {
  const llamadas: Array<[SupabaseClient, string, FacturapiAmbiente | undefined]> = [];
  const resolver: typeof getFacturapiClient = async (admin, organizationId, ambiente) => {
    llamadas.push([admin, organizationId, ambiente]);
    return { ok: true, data: { client: {}, apiKey: "simulada", ambiente: ambienteRespuesta ?? ambiente ?? "sandbox", facturapiOrgId: null } };
  };
  return { resolver, llamadas };
}

Deno.test("REP legacy usa la credencial del ambiente de la factura vigente de la organización", async () => {
  const { supabase, filtros } = fuenteFactura(factura);
  const admin = fuenteFactura(null).supabase;
  const { resolver, llamadas } = credenciales();
  const result = await resolverClientePagoLegacy(supabase, admin, pago, jsonResponse, resolver);

  assertEquals(filtros, [["id", "factura-1"], ["organization_id", "org-1"], ["deleted_at", null]]);
  assertEquals(llamadas, [[admin, "org-1", "live"]]);
  if (result instanceof Response) throw new Error("La identidad fiscal de la factura es verificable");
  assertEquals(result.factura, factura);
  assertEquals(result.facturapi.ambiente, "live");
});

Deno.test("REP legacy no usa credenciales si no se pudo verificar el ambiente", async () => {
  const { resolver, llamadas } = credenciales();
  const casos = [
    { origen: fuenteFactura(null), pago },
    { origen: fuenteFactura(factura), pago: { ...pago, factura_id: null } },
    { origen: fuenteFactura({ ...factura, ambiente: "desconocido" }), pago },
    { origen: fuenteFactura({ ...factura, organization_id: "otra-org" }), pago },
    { origen: fuenteFactura(factura, new Error("mensaje interno")), pago },
  ];
  for (const caso of casos) {
    const { supabase } = caso.origen;
    const result = await resolverClientePagoLegacy(supabase, supabase, caso.pago, jsonResponse, resolver);
    if (!(result instanceof Response)) throw new Error("Debe detener la búsqueda");
    assertEquals(result.status, 409);
    assertEquals((await result.json()).error, "ambiente_cfdi_origen");
  }
  assertEquals(llamadas, []);
});

Deno.test("REP legacy rechaza una credencial resuelta en otro ambiente", async () => {
  const { supabase } = fuenteFactura({ ...factura, ambiente: "sandbox" });
  const { resolver, llamadas } = credenciales("live");
  const result = await resolverClientePagoLegacy(supabase, supabase, pago, jsonResponse, resolver);

  assertEquals(llamadas, [[supabase, "org-1", "sandbox"]]);
  if (!(result instanceof Response)) throw new Error("Debe detener la búsqueda");
  assertEquals(result.status, 409);
  assertEquals((await result.json()).error, "ambiente_cfdi_origen");
});

Deno.test("REP legacy verifica el id remoto exacto y el UUID de la factura original", async () => {
  const ids: string[] = [];
  const client = { invoices: { async retrieve(id: string) {
    ids.push(id);
    return { id, uuid: factura.uuid_fiscal.toLowerCase() };
  } } };
  assertEquals(await verificarFacturaOrigenPagoLegacy(client, factura), true);
  assertEquals(ids, [factura.facturapi_id]);
});

Deno.test("REP legacy conserva el claim cuando el documento de origen difiere o no es consultable", async () => {
  const ids: string[] = [];
  const client = { invoices: { async retrieve(id: string) {
    ids.push(id);
    return { id: "otra-factura", uuid: factura.uuid_fiscal };
  } } };
  assertEquals(await verificarFacturaOrigenPagoLegacy(client, { facturapi_id: null, uuid_fiscal: null }), false);
  assertEquals(await verificarFacturaOrigenPagoLegacy(client, { ...factura, facturapi_id: "PENDING:claim" }), false);
  assertEquals(ids, []);
  assertEquals(await verificarFacturaOrigenPagoLegacy(client, factura), false);
  assertEquals(await verificarFacturaOrigenPagoLegacy({ invoices: { async retrieve(id: string) {
    return { id, uuid: "53f36565-bbe4-46aa-8fee-4d3c8da953e8" };
  } } }, factura), false);
  assertEquals(await verificarFacturaOrigenPagoLegacy({ invoices: { async retrieve() {
    throw new Error("error simulado de FacturAPI");
  } } }, factura), false);
});
