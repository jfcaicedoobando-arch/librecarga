import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { listTools, toolCall, withLinks } from "./tools.ts";
import { oauthToolOutput } from "./privacy.ts";
import { cuenta, id, base } from "./handler.fixture.ts";

const datos = { cuenta, fecha: "2026-08-31", lote: id };
const propuesta = { ...datos, revision: "a".repeat(64), clave: id, motivo: "Reemplazos comprobados" };
const preparar = "lc_preparar_correccion_lote";
const revisar = "lc_revisar_lote_cobros";

Deno.test("MCP lote: solo lectura, propuesta versionada y sin escritura directa", () => {
  assertEquals(listTools(false).some(t => t.name === preparar), false);
  assertEquals(toolCall(revisar, datos, false), { action: "consultar", data: { ...datos, vista: "lote_cobro" } });
  assertEquals(toolCall(preparar, propuesta, false), null);
  assertEquals(toolCall(preparar, { ...propuesta, monto: 1 }, true), null);
  assertEquals(toolCall(preparar, { ...propuesta, revision: "" }, true), null);
  assertEquals(toolCall("lc_aprobar_lote", propuesta, true), null);
  assertEquals(toolCall(preparar, propuesta, true), {
    action: "preparar", data: { ...propuesta, accion: "corregir_lote" },
  });
});

Deno.test("MCP lote: enlace sin token, estado y campos mínimos para OAuth", () => {
  const resumen = { ...datos, accion: "corregir_lote", motivo: "privado", aplicaciones: [{ pago: id, notas: "privado" }] };
  const salida = oauthToolOutput(preparar, { id, cuenta, fecha: datos.fecha, resumen });
  assertEquals(salida.resumen, { ...datos, accion: "corregir_lote", aplicaciones: [{ pago: id }] });
  assertEquals(JSON.stringify(oauthToolOutput(revisar, resumen)).includes("privado"), false);
  assertEquals(Reflect.get(withLinks(salida, base), "revision"), base + "/tesoreria/conciliacion?cuenta=" + cuenta + "&mes=2026-08&mcp=" + id);
});

Deno.test("El enlace de consulta del lote conserva cuenta, fecha y mes, sin parámetros de preparación", () => {
  const url = base + "/tesoreria/estado-cuenta?cuenta=" + cuenta + "&fecha=2026-08-31&lote=" + id + "&mes=2026-08";
  const listado = { cuenta, fecha: datos.fecha, lotes: [{ lote: id, pendiente: true, token: "privado" }] };
  assertEquals(withLinks(oauthToolOutput(revisar, listado), base), {
    cuenta, fecha: datos.fecha, lotes: [{ lote: id, pendiente: true, url }],
  });
  const detalle = { ...datos, bloqueo: null, revision: propuesta.revision };
  assertEquals(withLinks(oauthToolOutput(revisar, detalle), base), { ...detalle, url });
  for (const extra of [{ fecha: "2026-02-31" }, { lote: "otro" }, { cuenta: "otro" }]) {
    const ajeno = { ...datos, ...extra };
    assertEquals(withLinks(ajeno, base), ajeno);
  }
});
