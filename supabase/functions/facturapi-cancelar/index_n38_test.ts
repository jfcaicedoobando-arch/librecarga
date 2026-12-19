/**
 * Ola 4 · N38 — resolveSustitutaSnapshot sin filtro de organización.
 * Cubre: (a) el snapshot expone `organizationId`; (b) `index.ts` rechaza con
 * 422 `sustituta_otra_org` cuando la sustituta pertenece a otra organización.
 */
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { resolveSustitutaSnapshot } from "./cancelacion.ts";

import { ejecutarCancelacionFactura } from "./ejecutarCancelacionFactura.ts";

Deno.test("resolveSustitutaSnapshot: incluye organization_id en el select y en el resultado (shape)", () => {
  const cancelacionSource = Deno.readTextFileSync(new URL("./cancelacion.ts", import.meta.url));
  assertStringIncludes(cancelacionSource, "organization_id");
  assertStringIncludes(cancelacionSource, "organizationId: data.organization_id");
  assert(typeof resolveSustitutaSnapshot === "function");
});

Deno.test("cancelación rechaza con 422 una sustituta de otra organización", async () => {
  const supabase = {
    from(table: string) {
      return {
        select() { return this; },
        eq() { return this; },
        in() { return this; },
        limit() { return this; },
        async maybeSingle() {
          if (table === "user_roles") return { data: null, error: null };
          if (table === "organization_members") return { data: { role: "contador" }, error: null };
          return { data: filas.shift(), error: null };
        },
      };
    },
  } as unknown as Parameters<typeof ejecutarCancelacionFactura>[1];
  const filas = [
    { id: "sustituta", uuid_fiscal: "uuid-sat", facturapi_id: "facturapi-s", organization_id: "otra-org", ambiente: "sandbox" },
    { id: "original", facturapi_id: "facturapi-o", organization_id: "org", ambiente: "sandbox", deleted_at: null },
  ];
  const respuesta = await ejecutarCancelacionFactura({
    factura_id: "original", motivo: "01", sustituida_por_factura_id: "sustituta",
  }, supabase, { id: "actor" } as Parameters<typeof ejecutarCancelacionFactura>[2],
  (body, status) => Response.json(body, { status }));
  assertEquals(respuesta.status, 422);
  assertEquals((await respuesta.json()).error, "sustituta_otra_org");
});

Deno.test("resolveSustitutaSnapshot: ok:false cuando la sustituta no tiene uuid_fiscal/facturapi_id", async () => {
  const fakeSupabase = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() {
          return { data: { id: "f1", uuid_fiscal: null, facturapi_id: null, organization_id: "org-a" } };
        },
      };
    },
  } as unknown as Parameters<typeof resolveSustitutaSnapshot>[0];
  const res = await resolveSustitutaSnapshot(fakeSupabase, "f1");
  assertEquals(res.ok, false);
});

Deno.test("resolveSustitutaSnapshot: ok:true devuelve organizationId de la sustituta (cross-org detectable)", async () => {
  const fakeSupabase = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() {
          return {
            data: {
              id: "f-sustituta", uuid_fiscal: "uuid-x", facturapi_id: "fapi-x",
              organization_id: "org-ajena",
            },
          };
        },
      };
    },
  } as unknown as Parameters<typeof resolveSustitutaSnapshot>[0];
  const res = await resolveSustitutaSnapshot(fakeSupabase, "f-sustituta");
  assert(res.ok);
  if (res.ok) {
    assertEquals(res.organizationId, "org-ajena");
    // Este es el valor que index.ts compara contra `factura.organization_id`
    // (de OTRA org, distinta a la de la factura a cancelar) para rechazar
    // con 422 sustituta_otra_org.
    assert(res.organizationId !== "org-a-que-cancela");
  }
});
