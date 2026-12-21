import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { comprobarSustitucion } from "./comprobarSustitucion.ts";

const original = {
  id: "original", organization_id: "org", sustituida_por: "nueva", uuid_fiscal: "uuid1",
  cliente_id: "uno", moneda: "USD", ambiente: "sandbox",
};
const nueva = {
  ok: true, uuid: "uuid2", facturapiId: "pac2", organizationId: "org", ambiente: "sandbox",
  clienteId: "uno", moneda: "USD", estado: "Emitida", original: "original",
} as const;
const solicitud = { motivo: "01", sustituida_por_factura_id: "nueva" };

function cliente(pagada: boolean, conExpediente = false, fallo?: string) {
  return createClient("http://127.0.0.1", "local", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input) => {
        const { pathname, searchParams: p } = new URL(String(input));
        assertEquals(p.get("organization_id"), "eq.org");
        if (fallo && pathname.endsWith(fallo)) return Promise.resolve(Response.json({ message: "lectura" }, { status: 403 }));
        if (pathname.endsWith("/pagos_factura")) {
          assertEquals(p.get("factura_id"), "eq.original");
          assertEquals(p.get("deleted_at"), "is.null");
          assertEquals(p.get("limit"), "1");
          return Promise.resolve(Response.json(pagada ? [{ id: "p" }] : []));
        }
        assertEquals(pathname, "/rest/v1/refacturaciones");
        assertEquals(p.get("factura_nueva_id"), "eq.nueva");
        assertEquals(p.get("factura_original_id"), "eq.original");
        assertEquals(p.get("cliente_origen_id"), "eq.uno");
        assertEquals(p.get("estado"), "eq.abierto");
        assertEquals(p.get("ruta_fiscal"), "eq.01");
        return Promise.resolve(Response.json(conExpediente && p.get("cliente_destino_id") === "eq.dos" ? [{ id: "r" }] : []));
      },
    },
  });
}

Deno.test("sustitución directa sin pagos y con UUID coincidente", async () => {
  assertEquals(await comprobarSustitucion(cliente(false), original, nueva, { motivo: "01", sustituye_uuid: "UUID2" }), null);
});

Deno.test("sin expediente de refacturación se conservan los cobros de la original", async () => {
  const resultado = await comprobarSustitucion(cliente(true), original, nueva, solicitud);
  assertEquals(resultado?.error, "LC_FAC_SUSTITUCION_CON_PAGOS");
});

Deno.test("el expediente abierto identifica a los dos clientes y permite reasignar los cobros", async () => {
  const cambio = { ...nueva, clienteId: "dos" };
  assertEquals(await comprobarSustitucion(cliente(true, true), original, cambio, solicitud), null);
  assertEquals((await comprobarSustitucion(cliente(false), original, cambio, solicitud))?.error, "LC_SUSTITUCION_CFDI_NO_VIGENTE");
});

Deno.test("lectura fallida de pagos o del expediente bloquea el envío al proveedor", async () => {
  for (const tabla of ["pagos_factura", "refacturaciones"]) {
    const resultado = await comprobarSustitucion(cliente(true, false, tabla), original, nueva, solicitud);
    assertEquals(resultado?.error, "sustitucion_no_verificada");
  }
});

Deno.test("los datos de sustitución deben ser recíprocos, vigentes y de la misma moneda", async () => {
  for (const cambio of [{ moneda: "MXN" }, { original: "otra" }, { estado: "Cancelada" }, { organizationId: "otra" }, { uuid: "UUID1" }]) {
    const resultado = await comprobarSustitucion(cliente(false), original, { ...nueva, ...cambio }, solicitud);
    assertEquals(resultado?.error, "LC_SUSTITUCION_CFDI_NO_VIGENTE");
  }
  for (const cambio of [{ motivo: "02" }, { sustituye_uuid: "otro" }, { sustituida_por_factura_id: "otra" }]) {
    const resultado = await comprobarSustitucion(cliente(false), original, nueva, { ...solicitud, ...cambio });
    assertEquals(resultado?.error, "LC_SUSTITUCION_CFDI_NO_VIGENTE");
  }
});
