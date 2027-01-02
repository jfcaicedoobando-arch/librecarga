import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { mcp, type Invoke } from "./handler.ts";
import { request, id, cuenta, base } from "./handler.fixture.ts";
import { listTools } from "./tools.ts";
import { permiso, habilitadas } from "./lecturas.ts";
import original from "./catalogo.fixture.json" with { type: "json" };
import { excepciones } from "./excepciones.ts";
import { remesa } from "./remesa.ts";
import { repAgrupado } from "./repEnBanco.ts";

const perfil = { preparar: false, modular: true, revisionLecturas: id, lecturas: ["lc_cuentas"] };

function lecturasApunte(fecha: string, importe: number, uso: Record<string, unknown>) {
  const partida = { movimiento: cuenta, importe, ...uso, documentos: [] };
  const evento = { id, ...partida, estado: "vigente", siguienteDocumentos: null };
  const detalle = { source_id: id, totalHistorial: 1, paginaHistorial: 0, siguienteHistorial: null,
    reintegroConciliado: uso.reintegroConciliado, historial: [evento] };
  const corte = { corte: fecha, zonaHoraria: "America/Mexico_City" };
  const excepcion = excepciones.salida({
    ...corte, total: 1, siguienteCursor: null, filas: [],
    resumen: { completa: true, meses: [], conRemanente: 0, sinRemanente: 1, remanentes: { MXN: "0" }, detalle },
  }, base);
  const saldos = { disponible: "0", remanente: "0", simulado: String(importe), exceso: String(importe) };
  const simulado = remesa.salida({
    ...corte, cuenta, revision: "1".repeat(64), viable: false, soloErp: false, numeroPartidas: 1, movimientos: [],
    depositos: [{ ...saldos, linea: id, fecha, statementId: id, version: 1, moneda: "MXN", banco: String(importe),
      elegible: false, requiereAviso: false, estadoAviso: "no_requerido", aviso: null, incompleta: false,
      partidas: [{ ...partida, elegible: false, motivoElegibilidad: "sin_saldo", documentosTruncados: false }] }],
  }, base);
  return [excepcion, simulado];
}

Deno.test("Evergreen · excepciones y simulación respetan el reintegro sin crear documentos", () => {
  for (const r of lecturasApunte("2026-12-23", 63000, { reintegroConciliado: true, referencia: "privado" })) {
    const json = JSON.stringify(r);
    const salida = JSON.parse(json);
    if (salida.resumen) assertEquals(salida.resumen.detalle.reintegroConciliado, true);
    const partidas = salida.resumen?.detalle.historial ?? salida.depositos[0].partidas;
    assertEquals(partidas.length, 1);
    assertEquals(partidas[0].reintegroConciliado, true);
    assertEquals(partidas[0].documentos, []);
    assert(!json.includes("privado") && !json.includes("repAgrupado"));
  }
});

Deno.test("Las lecturas modulares muestran el REP sin exponer el archivo ni inventar documentos internos", () => {
  const aplicado = { estado: "aplicado", folio: "P241" };
  for (const r of lecturasApunte("2026-12-07", 63220, { repAgrupado: { ...aplicado, xml: "privado" } })) {
    const json = JSON.stringify(r);
    assert(json.includes(JSON.stringify(aplicado)) && json.includes('"documentos":[]') && !json.includes("privado"));
  }
  assert(!repAgrupado.safeParse({ ...aplicado, folio: "P241 con texto libre" }).success);
  assert(!repAgrupado.safeParse({ ...aplicado, estado: "reservado" }).success);
});

Deno.test("Se conserva cada herramienta original por permiso, incluidas las dos de documentos REP", () => {
  for (const [escribe, fiscal] of [[false, false], [false, true], [true, false], [true, true]]) {
    const esperadas = [...original.lectura, ...(escribe ? original.preparacion : []),
      ...(escribe && fiscal ? original.rep : [])];
    const disponibles = listTools(escribe, fiscal);
    assertEquals(disponibles.map(t => t.name).sort(), esperadas.sort());
    assertEquals(disponibles.filter(t => t.annotations.destructiveHint).map(t => t.name).sort(),
      escribe && fiscal ? ["lc_cancelar_original_rep", "lc_timbrar_sustituto_rep"] : []);
  }
});

Deno.test("La conexión limitada sólo entrega campos explícitos y respeta la versión de acceso", async () => {
  const invoke: Invoke = (_hash, accion, datos) => {
    if (accion === "contexto") return Promise.resolve({ data: perfil });
    if (accion === "conectado") return Promise.resolve({ data: { ok: true } });
    assertEquals(accion, "lectura");
    assertEquals(datos, { nombre: "lc_cuentas", revision: id, filtros: {} });
    return Promise.resolve({ data: { cuentas: [{ id: cuenta, moneda: "MXN", ultimos: "0101", alias: "ajeno" }] } });
  };
  const listado = await mcp(request("tools/list", {}), invoke);
  assertEquals((await listado.json()).result.tools.map((x: {name:string}) => x.name), ["lc_cuentas"]);
  const r = await mcp(request("tools/call", { name: "lc_cuentas", arguments: {} }), invoke);
  assertEquals((await r.json()).result.structuredContent, { cuentas: [{ id: cuenta, moneda: "MXN", ultimos: "0101" }] });
  for (const name of ["lc_consultar_banco", "lc_preparar", "lc_descargar_xml_rep"]) {
    const denegada = await mcp(request("tools/call", { name, arguments: {} }), invoke);
    assertEquals((await denegada.json()).error.code, -32602);
  }
});

Deno.test("Cambio de autorización durante la lectura descarta la respuesta", async () => {
  let vigente = true;
  const invoke: Invoke = (_hash, action) => {
    if (action === "contexto") return Promise.resolve({ data: vigente ? perfil : { ...perfil, revisionLecturas: cuenta } });
    vigente = false;
    return Promise.resolve({ data: { cuentas: [{ id: cuenta, moneda: "MXN", ultimos: "4444" }] } });
  };
  const r = await mcp(request("tools/call", { name: "lc_cuentas", arguments: {} }), invoke);
  const res = await r.json();
  assert(res.result.isError);
  assert(!JSON.stringify(res).includes(cuenta));
  assertEquals(habilitadas(permiso({ ...perfil, revisionLecturas: null })), []);
});
