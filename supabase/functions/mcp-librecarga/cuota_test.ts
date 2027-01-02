import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { mcp, type Invoke } from "./handler.ts";
import { base, id, request } from "./handler.fixture.ts";
import { permiso } from "./lecturas.ts";

Deno.test("MCP publica los segundos de la cuota para alertas, preparación y operaciones", async () => {
  const contexto = { preparar: true, lecturas: ["lc_alertas_embarques"], revisionLecturas: id };
  const limite = { error: "MCP_LIMITE", retry_after: 17, interno: "No publicar" };
  const invoke: Invoke = async (_digest, accion) => {
    if (accion === "contexto") return { data: contexto };
    assert(["lectura", "preparar"].includes(accion));
    return { data: limite };
  };
  const operaciones: Invoke = async (_digest, accion) => {
    if (accion === "contexto") return { data: { permisos: ["cerrar"] } };
    assertEquals(accion, "preparar");
    return { data: limite };
  };
  const oauth = { profileId: id, write: true, operaciones: true, lecturas: permiso(contexto), challenge: "Bearer", tools: (t: unknown[]) => t };
  const motivo = "Solicitud sintética para comprobar la cuota";
  for (const grant of [undefined, oauth]) {
    for (const [name, args] of [
      ["lc_alertas_embarques", { soloSinBloqueosCierre: true }],
      ["lc_preparar", { clave: id, linea: id, accion: "aclarar", motivo }],
      ["lc_preparar_operacion_embarque", { clave: id, embarque: id, accion: "cerrar", motivo }],
    ]) {
      const response = await mcp(request("tools/call", { name, arguments: args }), invoke, base, grant, { operaciones });
      assertEquals(response.status, 200);
      assertEquals((await response.json()).result, {
        isError: true,
        structuredContent: { error: "MCP_LIMITE", retryable: true, nextAction: "wait", retry_after: 17 },
        content: [{ type: "text", text: "Se alcanzó el límite. Espera 17 segundos." }],
      });
    }
  }
});

Deno.test("MCP conserva el error de cuota legado y sólo acepta segundos enteros positivos", async () => {
  for (const retry_after of [undefined, null, "17", 0, -1, 1.5, 1]) {
    const invoke: Invoke = async (_digest, accion) => accion === "contexto"
      ? { data: { preparar: false } } : { data: { error: "MCP_LIMITE", retry_after } };
    const response = await mcp(request("tools/call", { name: "lc_cuentas", arguments: {} }), invoke, base);
    const { result } = await response.json();
    assertEquals(result?.structuredContent, {
      error: "MCP_LIMITE", retryable: true, nextAction: "wait", ...(retry_after === 1 ? { retry_after } : {}),
    });
    assertEquals(result.content[0].text, retry_after === 1
      ? "Se alcanzó el límite. Espera 1 segundo." : "Se alcanzó el límite. Espera un minuto.");
  }
});
