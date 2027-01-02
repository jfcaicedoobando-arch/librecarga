import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { base, cuenta, id, request } from "./handler.fixture.ts";
import { type Invoke, mcp } from "./handler.ts";
import { listTools, toolCall, withLinks } from "./tools.ts";

const linea = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const contraparte = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const traspaso = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const fecha = "2026-08-17";
const revision = "a".repeat(64);
const motivo = "Se cotejaron los dos estados de cuenta";
const rango = { cuenta, inicio: fecha, fin: fecha, linea };
const par = { cuenta, linea, contraparte };
const propuesta = { ...par, clave: id, revision, motivo };
const revisar = "lc_revisar_traspasos";
const ver = "lc_previsualizar_traspaso";
const preparar = "lc_preparar_traspaso_historico";
const detalle = "lc_detalle_traspaso";
const accion = "traspaso_historico";

Deno.test("sólo tres consultas y una propuesta de traspaso, con contratos cerrados", () => {
  const consultas = listTools(false);
  const todas = listTools(true);
  for (const [name, args, vista] of [
    [revisar, rango, "traspasos"], [ver, par, "vista_traspaso"],
    [detalle, { traspaso }, "detalle_traspaso"], [preparar, propuesta, null],
  ] as const) {
    assertEquals(consultas.some(t => t.name === name), !!vista);
    assertEquals(todas.find(t => t.name === name)?.annotations.readOnlyHint, !!vista);
    const llamada = vista ? { action: "consultar", data: { ...args, vista } } as const
      : { action: "preparar", data: { ...args, accion } } as const;
    assertEquals(toolCall(name, args, true), llamada);
    assertEquals(toolCall(name, args, false), vista ? llamada : null);
    for (const campo of ["org", "accion", "vista", "consulta", "tipoCambio", "importe", "estado", "aprobar"]) {
      assertEquals(toolCall(name, { ...args, [campo]: id }, true), null);
    }
  }
  for (const name of ["lc_aprobar_traspaso", "lc_registrar_traspaso", "lc_revertir_traspaso"])
    assertEquals(toolCall(name, propuesta, true), null);
  assert(toolCall(revisar, { cuenta, inicio: fecha, fin: fecha }, false));
  assert(toolCall(revisar, { ...rango, fin: "2027-08-17" }, false));
  for (const fin of ["2026-02-30", "2026-08-16", "2027-08-18"]) assertEquals(toolCall(revisar, { ...rango, fin }, false), null);
  for (const extra of [{ revision: undefined }, { revision: "a".repeat(63) }, { revision: "Z".repeat(64) },
    { motivo: " ".repeat(50) }, { motivo: "a".repeat(401) }, { clave: "123" }, { linea: contraparte.toUpperCase() }]) {
    assertEquals(toolCall(preparar, { ...propuesta, ...extra }, true), null);
  }
  assertEquals(toolCall(ver, { ...par, contraparte: linea }, false), null);
  assertEquals(toolCall(detalle, { traspaso: "abc" }, false), null);
});

for (const oauth of [true, false]) {
  Deno.test("traspaso con " + (oauth ? "OAuth" : "clave") + " conserva ambas evidencias y oculta referencias y motivos", async () => {
    const oculto = { referencia: "privado", motivo: "privado", notas: "privado", adjunto: "privado" };
    const origen = { cuenta, linea, moneda: "USD", importe: 100, saldo: 500, proyectado: 400,
      statementId: id, version: 1, alias: "USD", ...oculto };
    const destino = { ...origen, cuenta: id, moneda: "MXN", linea: contraparte, importe: 1700, proyectado: 2200,
      alias: { notas: "privado" } };
    const vista = { ...par, ...oculto, estado: "disponible", fecha, origen, destino, tipoCambio: 17,
      referenciaCoincide: true, version: revision };
    const resultado = { ...vista, estado: "registrado", traspaso, folio: "TR-1",
      origen: { ...origen, movimiento: linea, pendiente: 0 }, destino: { ...destino, movimiento: contraparte, pendiente: 0 } };
    const acuse = { estado: "registrada", traspaso, folio: resultado.folio, resultado, ...oculto };
    const rpc: Invoke = async (_hash, op, data) => {
      if (op === "contexto") return { data: { preparar: true } };
      if (op === "conectado") return { data: { ok: true } };
      if (data.vista === "traspasos") return { data: { pares: [vista, { ...vista, destino: null }], truncado: true, ...oculto } };
      if (data.vista === "vista_traspaso") return { data: vista };
      if (data.vista === "detalle_traspaso") return { data: resultado };
      if (op === "preparar") assertEquals(data, { ...propuesta, accion });
      else assertEquals([op, data], ["estado", { id }]);
      return { data: { id, ...oculto, cuenta, fecha, resumen: { ...vista, accion },
        estado: op === "preparar" ? "pendiente" : "registrada", acuse: op === "preparar" ? null : acuse } };
    };
    const llamar = async (name: string, args: object) => {
      const res = await mcp(request("tools/call", { name, arguments: args }), rpc, base,
        oauth ? { write: true, profileId: id, challenge: "Bearer", tools: t => t } : undefined);
      const body = await res.json();
      assert(!JSON.stringify(body).includes("privado"));
      return body.result.structuredContent;
    };
    const pares = await llamar(revisar, rango);
    assertEquals(pares.truncado, true);
    assertEquals(pares.pares[0].referenciaCoincide, true);
    assertEquals(pares.pares[1].destino, null);
    const previa = await llamar(ver, par);
    assertEquals([previa.version, previa.origen.proyectado, previa.destino.importe], [revision, 400, 1700]);
    const pendiente = await llamar(preparar, propuesta);
    assertEquals(pendiente.acuse, null);
    assertEquals(pendiente.revision, base + "/tesoreria/conciliacion?cuenta=" + cuenta + "&mes=2026-08&linea=" + linea + "&fx=" + id);
    const s = await llamar("lc_estado", { id });
    assertEquals(s.revision, pendiente.revision);
    assertEquals(s.acuse.traspaso, traspaso);
    const final = await llamar(detalle, { traspaso });
    assertEquals(s.acuse.resultado, final);
    assertEquals([final.origen.movimiento, final.destino.movimiento, final.destino.pendiente], [linea, contraparte, 0]);
  });
}

Deno.test("una propuesta de traspaso incompleta no abre el diálogo de otra acción", () => {
  for (const extra of [{ fecha: "2026-02-31" }, { linea: "123" }, { cuenta: null }]) {
    const data = { id, cuenta, fecha, resumen: { accion, ...par, fecha, ...extra } };
    assertEquals(withLinks(data, base), data);
  }
});

Deno.test("MCP devuelve la paridad exacta y el folio de una recuperación sin autorizar movimientos", async () => {
  for (const [fecha, usd, mxn, tc] of [
    ["2026-12-15", 18617.88, 353024.84, 18.96160250],
    ["2026-12-24", 9305.03, 176320, 18.94889108],
  ] as const) {
    const vista = { ...par, fecha, estado: "disponible", version: revision, traspaso, folio: "TR-1", recuperado: true,
      tipoCambio: tc, origen: { cuenta, linea, moneda: "USD", importe: usd, pendiente: 0 },
      destino: { cuenta: id, linea: contraparte, moneda: "MXN", importe: mxn, pendiente: mxn } };
    const invoke: Invoke = (_, op, datos) => {
      if (op === "contexto") return Promise.resolve({ data: { preparar: true } });
      if (op === "conectado") return Promise.resolve({ data: { ok: true } });
      assertEquals(op, "preparar");
      assertEquals(datos, { ...propuesta, accion });
      return Promise.resolve({ data: { id, cuenta, fecha, resumen: { ...vista, accion }, estado: "pendiente" } });
    };
    const { result } = await (await mcp(request("tools/call", { name: preparar, arguments: propuesta }), invoke, base)).json();
    assertEquals(result.structuredContent.estado, "pendiente");
    const { origen, destino, tipoCambio, recuperado, folio } = result.structuredContent.resumen;
    assertEquals([origen.importe, destino.importe, tipoCambio, recuperado, folio], [usd, mxn, tc, true, "TR-1"]);
    assertEquals(Math.round(usd * tipoCambio * 100), Math.round(mxn * 100));
  }
});

Deno.test("sólo se muestran los errores previstos de traspasos", async () => {
  for (const code of ["LC_FX_AMBIGUA", "LC_FX_PERIODO", "LC_FX_DATOS", "LC_FX_ACCESO", "LC_FX_EXISTENTE", "LC_FX_REVISAR", "privado"]) {
    const res = await mcp(request("tools/call", { name: ver, arguments: par }),
      async (_, op) => op === "contexto" ? { data: { preparar: false } } : { data: null, error: code }, base);
    const { result } = await res.json();
    assertEquals(result.structuredContent.error, code === "privado" ? "MCP_ERROR" : code);
    assertEquals(result.structuredContent.retryable, false);
    assert(!JSON.stringify(result).includes("privado"));
  }
});
