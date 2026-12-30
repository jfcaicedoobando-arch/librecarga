import { assert, assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { base, cuenta, id, request } from "./handler.fixture.ts";
import { type Invoke, mcp } from "./handler.ts";
import { conAg19, originales } from "./ag19.ts";
import { salidaHerramienta } from "./privacy.ts";
import { withLinks, listTools, toolCall } from "./tools.ts";

const nombre = "lc_preparar_deposito_historico";
const archivo = "lc_archivar_xml_boveda";
const comunes = { cuenta, linea: id, statementId: cuenta, version: 3, clave: id, motivo: "Soporte del cliente" };
const datos = { ...comunes, cliente: cuenta, documentos: [id], tipoCambio: 18.55 };
const ruta = "clientes/" + cuenta + "/agosto.xml";

Deno.test("Depósitos históricos sólo se preparan, con documentos explícitos o un apunte indicado", () => {
  for (const t of [nombre, archivo]) {
    assert(!listTools(false).some(x => x.name === t));
    assertEquals(listTools(true).find(x => x.name === t)?.annotations.readOnlyHint, false);
  }
  assertEquals(toolCall(nombre, datos, false), null);
  assertEquals(toolCall(nombre, datos, true)?.action, "ag19_preparar");
  assert(toolCall(nombre, { ...comunes, movimiento: id }, true));
  for (const args of [comunes, { ...datos, documentos: [id, id] }, { ...datos, xml: "falso" },
    { ...datos, confirmar: true }, { ...datos, tipoCambio: 0 }, { ...comunes, movimiento: cuenta, tipoCambio: 18 }]) {
    assertEquals(toolCall(nombre, args, true), null);
  }
});

Deno.test("Depósito desde MCP · la referencia a la ficha es privada y el aviso se valida en el ERP", async () => {
  const fuente = { org: id, actor: id, rutas: { [id]: ruta } };
  const invoke: Invoke = async (_, accion, args) => {
    if (accion === "contexto") return { data: { preparar: true } };
    if (accion === "conectado") return { data: {} };
    if (accion === "ag19_fuentes") return { data: fuente };
    assertEquals(accion, "ag19_preparar");
    assertEquals(args, { pedido: datos, originales: { [id]: "<ejemplo/>" } });
    return { data: { id, cuenta, linea: id, fecha: "2026-08-04", modo: "historico",
      motivo: "SENSIBLE", referencia: "SENSIBLE", originales: "SENSIBLE", facturas: [{ folio: "937", huella: "SENSIBLE" }] } };
  };
  const llamar = conAg19(invoke, async path => path === ruta ? new Blob(["<ejemplo/>"]) : null);
  const resp = await mcp(request("tools/call", { name: nombre, arguments: datos }), llamar, base);
  const body = await resp.json();
  const d = body.result.structuredContent;
  assert(!JSON.stringify(body).includes("SENSIBLE"));
  assertEquals(d.facturas, [{ folio: "937" }]);
  assertEquals(d.url, base + "/tesoreria/conciliacion?cuenta=" + cuenta + "&mes=2026-08&linea=" + id + "&ag19=" + id);
  const seguro = salidaHerramienta("lc_expediente_erp_anterior", { cliente: cuenta, documentos: [{ id, ruta }] }, true);
  assertEquals(withLinks(seguro, base), { cliente: cuenta, documentos: [{ id }], url: base + "/clientes/" + cuenta + "?tab=documentos" });
  await assertRejects(() => originales(fuente, id, async () => null));
  await assertRejects(() => originales(fuente, cuenta, async () => new Blob([new Uint8Array(1048577)])));
});
