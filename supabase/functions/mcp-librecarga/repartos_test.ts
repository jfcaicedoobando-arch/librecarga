import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { base, cuenta, id, request } from "./handler.fixture.ts";
import { mcp, type Invoke } from "./handler.ts";
import { toolCall } from "./tools.ts";
import { failure, safeError } from "./errores.ts";

const fecha = "2026-08-26";
const documento = { cuenta, statementId: id, version: 1 };
const linea = { ...documento, linea: id };
const rango = { inicio: fecha, fin: fecha };
const posibles = { ...linea, posibilidades: true };
const lote = { ...linea, fecha, lote: cuenta };
const oculto = "dato confidencial";
const partida = {
  movimiento: id, cliente: cuenta, fechaMovimiento: fecha, disponible: 7270, elegible: true,
  referencia: oculto, motivoElegibilidad: "posible", ruta: oculto,
  documentos: [{ factura: cuenta, pago: id, folio: "F959", folioRep: "P28", monto: 7270, pdf: oculto }],
};
const grupo = { requiereAviso: true, estadoAviso: "vigente", avisoId: id, versionAviso: 2, archivo: oculto, partidas: [partida] };
const posibilidades = {
  ...linea, fecha, pendiente: 41870, incompleta: true, referencia: oculto,
  grupos: [grupo], individuales: [partida], aclaraciones: [{ ...partida, elegible: false, estadoConciliacion: "Ignorado" }],
};

Deno.test("Las ampliaciones exigen una línea inequívoca, documento y versión juntos", () => {
  const banco = "lc_consultar_banco", detalle = "lc_detalle_operativo", revisar = "lc_revisar_lote_cobros";
  assert(toolCall(banco, { cuenta, ...rango }, false));
  assert(toolCall(detalle, documento, false));
  assert(toolCall(revisar, { cuenta, fecha }, false));
  assert(toolCall(revisar, lote, false));
  for (const key of ["linea", "statementId", "version"]) {
    assertEquals(toolCall(banco, { ...rango, ...posibles, [key]: undefined }, true), null);
    assertEquals(toolCall(revisar, { ...lote, [key]: undefined }, true), null);
    assertEquals(toolCall(detalle, { ...posibles, [key]: undefined }, true), null);
  }
  assertEquals(toolCall(banco, { ...linea, ...rango }, true), null);
  assertEquals(toolCall(revisar, { ...lote, lote: undefined }, true), null);
  assertEquals(toolCall(detalle, { ...posibles, empresa: id }, true), null);
});

async function consultar(name: string, args: object, data: Record<string, unknown>, oauth: boolean) {
  const invoke: Invoke = (_, op) => Promise.resolve({ data: op === "contexto" ? { preparar: true } : data });
  const res = await mcp(request("tools/call", { name, arguments: args }), invoke, base, oauth ? {
    write: true, profileId: id, challenge: "Bearer", tools: t => t,
  } : undefined);
  const { result } = await res.json();
  assert(result && !result.isError);
  assert(!JSON.stringify(result).includes(oculto));
  assertEquals(JSON.parse(result.content[0].text), result.structuredContent);
  return result.structuredContent;
}

for (const oauth of [false, true]) {
  Deno.test("Tasas del puente en cola, REP y cobro sin exponer respaldos · OAuth " + oauth, async () => {
    const p = { estado: "listo", discrepancia: false, moneda: "USD", fechaPago: fecha,
      tcCobro: 17.1092, tcRep: 17.1092, origenCobro: "rep_sustituto", origenRep: "rep_sustituto" };
    const paridadPuente = { ...p, xml: oculto, aviso: oculto };
    const doc = { documento: id, pago: cuenta, paridadPuente };
    const cola = await consultar("lc_estado_envios", rango, {
      estado: "paused", payload: oculto, eventos: [
        { paridadPuente, tcPreparado: 16.89, tcVigente: p.tcRep, discrepanciaTc: true, fechaPago: fecha, issue: oculto },
        { paridadPuente: { ...p, origenRep: oculto }, tcPreparado: oculto, tcVigente: null, discrepanciaTc: null },
      ],
    }, oauth);
    const factura = await consultar("lc_buscar_factura", { cuenta, folioRep: "P21" }, { documentos: [doc] }, oauth);
    const detalle = await consultar("lc_detalle_operativo", documento, { ...documento, desde: fecha,
      renglones: [{ source_id: id, fecha, historial: [{ documentos: [doc] }] }] }, oauth);
    const [primero, invalido] = cola.eventos;
    assertEquals([cola.estado, primero.tcPreparado, primero.tcVigente, primero.discrepanciaTc], ["paused", 16.89, 17.1092, true]);
    assertEquals([invalido.paridadPuente, invalido.tcPreparado, invalido.discrepanciaTc], [null, null, null]);
    assertEquals(primero.paridadPuente, { ...p, aviso: null });
    assertEquals(factura.documentos[0].paridadPuente, primero.paridadPuente);
    assertEquals(detalle.renglones[0].historial[0].documentos[0].paridadPuente, primero.paridadPuente);
  });

  Deno.test("Grupo 3 · folios, evidencia y acuse filtrados con " + (oauth ? "OAuth" : "clave"), async () => {
    const data = { ...documento, desde: fecha, posibilidades };
    const b = await consultar("lc_consultar_banco", { ...posibles, ...rango }, data, oauth);
    const d = await consultar("lc_detalle_operativo", posibles, data, oauth);
    assertEquals(b.posibilidades, d.posibilidades);
    const p = b.posibilidades;
    assertEquals(p.origen, base + "/tesoreria/conciliacion?cuenta=" + cuenta + "&mes=2026-08&linea=" + id);
    assert(p.incompleta && p.grupos[0].requiereAviso);
    assertEquals(p.aclaraciones[0].estadoConciliacion, "Ignorado");
    const doc = p.grupos[0].partidas[0].documentos[0];
    assertEquals(doc.folioRep, "P28");
    assertEquals(doc.url, base + "/facturacion/" + cuenta + "?tab=cobros#cobro-" + id);
    const estado = await consultar("lc_estado", { id }, {
      id, cuenta, fecha, resumen: grupo, acuse: { vinculos: [{ ...partida, id }] },
    }, oauth);
    assertEquals(estado.resumen.partidas[0].documentos, [doc]);
    assertEquals(estado.acuse.vinculos[0].documentos, [doc]);
    const partidas = [id, cuenta].map((avisoId, i) => ({
      ...partida, requiereAviso: true, avisoId, estadoAviso: "vigente", versionAviso: i + 1, archivo: oculto,
    }));
    const doble = await consultar("lc_estado", { id }, {
      id, resumen: { requiereAviso: true, partidas },
    }, oauth);
    assertEquals(doble.resumen.partidas.map((p: typeof partidas[number]) =>
      [p.requiereAviso, p.avisoId, p.estadoAviso, p.versionAviso]),
    [[true, id, "vigente", 1], [true, cuenta, "vigente", 2]]);
    const vinculo = await consultar("lc_preparar", {
      clave: id, accion: "vincular", linea: id, destino: cuenta, motivo: "Cotejo de abono",
    }, { id, resumen: { ...grupo, accion: "vincular" } }, oauth);
    assertEquals(vinculo.resumen.avisoId, id);
    const l = await consultar("lc_revisar_lote_cobros", lote, {
      ...lote, diferencia: 0, diferenciaBanco: 0.5, importeBanco: 67833, remanenteBanco: 67833,
      ajustes: [{ movimiento: id, importe: -0.5, estadoConciliacion: "Ignorado", referencia: oculto }],
    }, oauth);
    assertEquals([l.diferencia, l.diferenciaBanco, l.ajustes[0].importe], [0, 0.5, -0.5]);
    assertEquals(new URL(l.url).searchParams.get("linea"), id);
  });
}

Deno.test("Ni el aviso ni el estado ignorado son errores de reintento", () => {
  for (const codigo of ["MCP_AVISO", "MCP_IGNORADO"]) {
    assertEquals(failure(codigo, base), { error: codigo, retryable: false, nextAction: "review_in_erp" });
    assert(safeError(codigo).includes("Tesorería"));
  }
});
