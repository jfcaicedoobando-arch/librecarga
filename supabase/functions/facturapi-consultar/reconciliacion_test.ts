import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  loadFactura,
  type LocalFactura,
  reconciliarSiAplica,
  type SBClient,
} from "./reconciliacion.ts";

const factura: LocalFactura = {
  id: "factura",
  facturapi_id: "remota",
  organization_id: "organizacion",
  estado: "Emitida",
  cancellation_status: "pending",
  uuid_fiscal: null,
  sustituida_por: null,
  total: 100,
  moneda: "MXN",
  rfc_cliente: null,
  ambiente: "sandbox",
};

for (const permitido of [true, false]) {
  Deno.test(`consulta de cancelación aceptada con permiso fiscal=${permitido}`, async () => {
    const llamadas: unknown[] = [];
    const supabase = {
      rpc(nombre: string, args: unknown) {
        llamadas.push([nombre, args]);
        return Promise.resolve({ error: permitido ? null : { code: "42501" } });
      },
      from(tabla: string) {
        llamadas.push(tabla);
        return { insert: () => Promise.resolve({ error: null }) };
      },
    } as unknown as SBClient;

    const reconciliada = await reconciliarSiAplica(
      supabase,
      factura,
      {
        status: "canceled",
        cancellation_status: "accepted",
      },
      ["estado distinto"],
      { id: "usuario" },
    );

    assertEquals(reconciliada, permitido);
    assertEquals(llamadas, [
      ["cerrar_cancelacion_factura_facturapi", { p_factura_id: "factura" }],
      ...(permitido ? ["bitacora_actividad"] : []),
    ]);
  });
}

Deno.test("loadFactura: rechaza PENDING: con 409 no_timbrada y deleted_at con 404", async () => {
  const makeSb = (data: Record<string, unknown> | null) => ({
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        maybeSingle: async () => ({ data, error: null }),
      };
    },
  } as unknown as SBClient);

  const pending = await loadFactura(makeSb({ ...factura, facturapi_id: "PENDING:123", deleted_at: null }), "factura");
  assertEquals(pending.ok, false);
  if (!pending.ok) {
    assertEquals(pending.res.status, 409);
    assertEquals((await pending.res.json()).error, "no_timbrada");
  }

  const deleted = await loadFactura(makeSb({ ...factura, deleted_at: "2026-01-01T00:00:00Z" }), "factura");
  assertEquals(deleted.ok, false);
  if (!deleted.ok) {
    assertEquals(deleted.res.status, 404);
    assertEquals((await deleted.res.json()).error, "factura_eliminada");
  }
});

Deno.test("reconciliacion: usa exigirInvoices, timeout, ambiente y updateStatus con fallback", () => {
  const src = Deno.readTextFileSync(new URL("./reconciliacion.ts", import.meta.url));
  assertStringIncludes(src, 'exigirInvoices(resolved.data.client, "retrieve")');
  assertStringIncludes(src, 'withFacturapiTimeout(');
  assertStringIncludes(src, '"invoices.updateStatus"');
  assertStringIncludes(src, 'getFacturapiClient(supabase, factura.organization_id, ambiente)');
  assertStringIncludes(src, 'const ambiente = normalizarAmbiente(factura.ambiente);');
  assertStringIncludes(src.replaceAll('\r\n', '\n'), 'factura.organization_id,\n    ambiente,');
});
