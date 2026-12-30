import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { mcp, type Invoke } from "./handler.ts";
import { request, id, cuenta } from "./handler.fixture.ts";
import { listTools } from "./tools.ts";
import { permiso, habilitadas } from "./lecturas.ts";
import original from "./catalogo.fixture.json" with { type: "json" };

const perfil = { preparar: false, modular: true, revisionLecturas: id, lecturas: ["lc_cuentas"] };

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
