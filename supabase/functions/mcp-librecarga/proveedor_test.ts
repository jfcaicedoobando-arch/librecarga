import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { base, cuenta, id, request } from "./handler.fixture.ts";
import { type Invoke, mcp } from "./handler.ts";
import { toolCall } from "./tools.ts";
import { salidaHerramienta } from "./privacy.ts";
import { herramientasProveedor } from "./proveedor.ts";

const fecha = "2026-08-21", motivo = "Comprobé los datos de la orden y los documentos";
const propuesta = { clave: id, motivo, cuenta };
const linea = { cuenta, statementId: id, version: 1, linea: id };
const doc = { factura: id, importe: 6403, tipoCambio: 17.123456 };
const entradas = [
  { expediente: "ELIMP90210" },
  { factura: id },
  { proveedor: id, folio: "QA1", fecha },
  { ...linea, proveedor: id },
  { ...propuesta, factura: id, destino: cuenta, costo: id },
  { ...propuesta, embarque: id, proveedor: id, costo: cuenta, entrante: id, folio: "QA1", fecha,
    importe: 6403, moneda: "USD", tipoCambio: 17.123456 },
  { ...propuesta, ...linea, proveedor: id, embarque: id, soporte: "Orden y desglose del proveedor",
    aplicaciones: [{factura: id, importe: 78.04, fechaAplicacion: fecha}] },
  { ...propuesta, ...doc, ...linea, soporte: "Orden de prueba con su recibo" },
];
Deno.test("cuatro consultas y cuatro propuestas de compras con contrato estricto", () => {
  assertEquals(herramientasProveedor.length, 8);
  for (const [i, t] of herramientasProveedor.entries()) {
    const args = entradas[i];
    assertEquals(toolCall(t.name, args, true)?.action, i < 4 ? "consultar" : "preparar");
    assertEquals(!!toolCall(t.name, args, false), i < 4);
    for (const campo of ["org", "accion", "vista", "confirmar", "archivo_path", "aprobada", "estado"]) {
      assertEquals(toolCall(t.name, { ...args, [campo]: id }, true), null);
    }
  }
  for (const [i, extra] of [[0, { embarque: id }], [2, { fecha: "2026-02-30" }], [3, { version: 0 }],
    [4, { motivo: "breve" }], [5, { moneda: "MXN" }], [6, { aplicaciones: [] }], [7, { soporte: "" }], [7, { importe: 0.001 }]] as const) {
    assertEquals(toolCall(herramientasProveedor[i].name, { ...entradas[i], ...extra }, true), null);
  }
});

for (const oauth of [true, false]) {
  Deno.test("MCP de compras con " + (oauth ? "OAuth" : "clave") + " conserva expediente, acuse y enlaces sin adjuntos", async () => {
    const oculto = { notas: "privado", archivo_path: "privado", soporte: "privado" };
    const documento = { id, accion: "pago", estado: "Cancelada", saldoDecimal: "0", ...oculto };
    const rpc: Invoke = async (_hash, op, data) => {
      if (op === "contexto") return { data: { preparar: true } };
      if (op === "conectado") return { data: { ok: true } };
      if (op === "consultar") return { data: { ...documento, ...linea, fecha, desde: fecha, expediente: "ELIMP90210",
        documentos: [documento], pagos: [oculto], entrantes: [oculto], facturas: [documento], costos: [oculto],
        partidas: [{ ...oculto, documentos: [{ ...oculto, tipo: "pago", monto: 6403 }] }] } };
      return { data: { id, cuenta, fecha, ...oculto, resumen: { accion: data.accion ?? "reasignar", factura: id,
        linea: id, ...oculto }, acuse: { estado: "registrada", ...oculto } } };
    };
    const llamar = async (name: string, args: object) => {
      const res = await mcp(request("tools/call", { name, arguments: args }), rpc, base,
        oauth ? { write: true, profileId: id, challenge: "Bearer", tools: t => t } : undefined);
      const body = await res.json();
      assert(!JSON.stringify(body).includes("privado"));
      return body.result.structuredContent;
    };
    const resultados = [];
    for (const [i, t] of herramientasProveedor.entries()) resultados.push(await llamar(t.name, entradas[i]));
    assertEquals(resultados[0].facturas[0].estado, "Cancelada");
    assertEquals(resultados[1].saldoDecimal, "0");
    assertEquals(resultados[2].documentos[0].url, base + "/compras/facturas/" + id);
    assertEquals(resultados[3].partidas[0].documentos[0].monto, 6403);
    assertEquals(resultados[4].revision, base + "/compras/facturas/" + id + "?ag06=" + id);
    assertEquals(resultados[5].revision, base + "/compras/buzon?ag06=" + id);
    assertEquals(resultados[6].revision, base + "/tesoreria/conciliacion?ag06=" + id + "&cuenta=" + cuenta + "&mes=2026-08&linea=" + id);
    assertEquals(resultados[7].revision, resultados[6].revision);
    const s = await llamar("lc_estado", { id });
    assertEquals(s.acuse.estado, "registrada");
    assertEquals(s.revision, resultados[4].revision);
  });
}

Deno.test("El acuse del anticipo conserva el reparto sin revelar textos ni cuentas libres", () => {
  const resultado = { estado: "registrado", anticipo: id, importe: 98, moneda: "USD", numeroPartidas: 2,
    remanenteBanco: 0, estadoEmbarque: "Cerrado" };
  const resumen = { accion: "anticipo_proveedor", linea: id, numeroPartidas: 2 };
  const acuse = { solicitud: id, estado: "registrada", movimiento: id, vinculo: cuenta };
  for (const oauth of [true, false]) {
    assertEquals(salidaHerramienta("lc_estado", {
      id, resumen: { ...resumen, soporte: "privado" },
      acuse: { ...acuse, resultado: { ...resultado, cuenta: "privado", ruta: "privada" } },
    }, oauth), { id, resumen, acuse: { ...acuse, resultado } });
  }
  const aplicacion = { factura: id, importe: 1, fechaAplicacion: fecha };
  assertEquals(toolCall("lc_preparar_aplicacion_anticipo_proveedor",
    { ...entradas[6], aplicaciones: [aplicacion, aplicacion] }, true), null);
});
