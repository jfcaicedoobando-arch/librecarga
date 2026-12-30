import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { base, cuenta, id, request } from "./handler.fixture.ts";
import { type Invoke, mcp } from "./handler.ts";
import { listTools, toolCall } from "./tools.ts";

const lecturas = [
  "previsualizar_consolidacion", "preparar_correccion_pago_proveedor",
  "preparar_consolidacion_compra", "preparar_consolidacion_documentos",
] as const;
const preparar = "lc_preparar_consolidacion_embarques", accion = "consolidacion_embarques";
const uuid = (letra: string) => id.replaceAll("1", letra);
const seleccion = { cuenta, origen: uuid("a"), destino: uuid("b"), facturaOrigen: uuid("c"), facturaDestino: uuid("d") };
const revision = "a".repeat(64), borrador = { ...seleccion, revision };
const propuesta = {
  ...borrador, clave: id, motivo: "Se duplicó el registro de la misma compra", soporte: "Orden bancaria de prueba",
  costosRetirar: [uuid("e")],
};
const fecha = "2026-08-11";
const costos = Array.from("0123456789a", uuid);

Deno.test("Consolidación ofrece cuatro lecturas sin escritura y una única propuesta con permiso de preparación", () => {
  const solo = listTools(false), todas = listTools(true);
  for (const [i, op] of lecturas.entries()) {
    const name = "lc_" + op;
    const args = i === 0 ? seleccion : borrador;
    assert(solo.find(t => t.name === name)?.annotations.readOnlyHint);
    assert(todas.find(t => t.name === name)?.annotations.readOnlyHint);
    assertEquals(toolCall(name, args, false), { action: op, data: args });
    assertEquals(toolCall(name, propuesta, true), null);
    if (i === 0) assertEquals(toolCall(name, borrador, false), null);
    else assertEquals(toolCall(name, seleccion, true), null);
  }
  assert(!solo.some(t => t.name === preparar));
  const completa = todas.find(t => t.name === preparar);
  assert(completa && !completa.annotations.readOnlyHint && !completa.annotations.destructiveHint);
  assertEquals(toolCall(preparar, propuesta, false), null);
  assertEquals(toolCall(preparar, {
    ...propuesta, motivo: " " + propuesta.motivo, soporte: propuesta.soporte + " ", origen: seleccion.origen.toUpperCase(),
  }, true), { action: "preparar", data: { ...propuesta, accion } });
  assert(toolCall(preparar, { ...propuesta, costosRetirar: [] }, true));
  assert(toolCall(preparar, { ...propuesta, costosRetirar: costos.slice(0, 10) }, true));
  for (const name of ["lc_aprobar_consolidacion_embarques", "lc_ejecutar_consolidacion", "lc_aprobar"])
    assertEquals(toolCall(name, propuesta, true, true), null);
});

Deno.test("Consolidación rechaza suplantar el ámbito, confirmar, elegir pagos, mezclar embarques o repetir costos", () => {
  for (const [i, name] of [...lecturas.map(op => "lc_" + op), preparar].entries()) {
    const args = name === preparar ? propuesta : i === 0 ? seleccion : borrador;
    for (const field of ["org", "usuario", "accion", "vista", "confirmar", "aprobar", "pagoDestino", "archivo", "monto"])
      assertEquals(toolCall(name, { ...args, [field]: id }, true), null);
    for (const field of Object.keys(args)) assertEquals(toolCall(name, { ...args, [field]: undefined }, true), null);
    for (const extra of [
      { cuenta: "invalida" }, { destino: seleccion.origen.toUpperCase() },
      { facturaDestino: seleccion.facturaOrigen.toUpperCase() }, { revision: revision.toUpperCase() },
      { revision: revision.slice(1) },
    ]) assertEquals(toolCall(name, { ...args, ...extra }, true), null);
  }
  for (const extra of [
    { costosRetirar: [uuid("e"), uuid("e").toUpperCase()] }, { costosRetirar: [123] },
    { costosRetirar: costos }, { clave: "abc" },
    { motivo: " ".repeat(60) }, { motivo: "a".repeat(19) }, { motivo: "a".repeat(401) },
    { soporte: "corto" }, { soporte: "a".repeat(161) }, { soporte: "https://example.com/orden" },
    { soporte: "correo@example.com" },
  ]) assertEquals(toolCall(preparar, { ...propuesta, ...extra }, true), null);
});

for (const oauth of [true, false]) {
  Deno.test("Consolidación con " + (oauth ? "OAuth" : "clave") + " oculta evidencia y enlaza a la misma revisión", async () => {
    const oculto = { soporte: "privado", motivo: "privado", referencia: "privado", archivo: "privado", autor: "privado" };
    const resumen = {
      ...borrador, accion, pagoOrigen: id, pagoDestino: uuid("f"), importe: 120,
      moneda: "USD", house: "H01", houseDestino: null, houseReemplazo: true, cotizacionOrigen: id,
      costosRetirar: [{ id: uuid("e"), concepto: "Terminal", importe: 18, moneda: "USD", ...oculto }],
      ventasRetirar: [{ id: uuid("d"), concepto: "Flete", importe: 150, moneda: "USD", ...oculto }],
      ventasDestino: [{ folio: "F10", importe: 150, moneda: "USD", ...oculto }], banco: oculto, ...oculto,
    };
    const acuse = { accion, factura: seleccion.facturaDestino, pago: id, importe: 120, moneda: "USD", ...oculto };
    const llamadas: string[] = [];
    const rpc: Invoke = (_hash, op, args) => {
      if (op === "contexto") return Promise.resolve({ data: { preparar: true } });
      if (op === "conectado") return Promise.resolve({ data: { ok: true } });
      llamadas.push(op);
      if (lecturas.some(nombre => op === nombre)) {
        assertEquals(args, op === lecturas[0] ? seleccion : borrador);
        return Promise.resolve({ data: { ...resumen, apto: false, bloqueos: ["REVISAR", oculto] } });
      }
      if (op === "preparar") assertEquals(args, { ...propuesta, accion });
      else assertEquals(args, { id });
      const aprobada = op === "estado";
      return Promise.resolve({ data: { id, cuenta, fecha, estado: aprobada ? "aprobada" : "pendiente",
        resumen, acuse: aprobada ? acuse : null, ...oculto } });
    };
    const llamar = async (name: string, args: object) => {
      const res = await mcp(request("tools/call", { name, arguments: args }), rpc, base,
        oauth ? { write: true, profileId: id, challenge: "Bearer", tools: t => t } : undefined);
      const body = await res.json();
      assert(!JSON.stringify(body).includes("privado"));
      return body.result.structuredContent;
    };
    for (const [i, op] of lecturas.entries()) {
      const vista = await llamar("lc_" + op, i === 0 ? seleccion : borrador);
      assertEquals(vista.revision, revision);
      assertEquals(vista.apto, false);
      assertEquals(vista.bloqueos, ["REVISAR"]);
      assertEquals(vista.origen, seleccion.origen);
      assertEquals(vista.houseDestino, null);
      assertEquals(vista.costosRetirar[0].id, uuid("e"));
      assertEquals(vista.ventasRetirar[0].importe, 150);
      assertEquals(vista.cotizacionOrigen, id);
    }
    const pendiente = await llamar(preparar, propuesta);
    assertEquals(pendiente.acuse, null);
    assertEquals(pendiente.resumen.ventasDestino[0].folio, "F10");
    assertEquals(pendiente.revision, base + "/tesoreria/conciliacion?cuenta=" + cuenta + "&mes=2026-08&mcp=" + id);
    const final = await llamar("lc_estado", { id });
    assertEquals(final.revision, pendiente.revision);
    assertEquals(final.acuse.pago, id);
    assertEquals(final.acuse.factura, seleccion.facturaDestino);
    assertEquals(llamadas, [...lecturas, "preparar", "estado"]);
  });
}
