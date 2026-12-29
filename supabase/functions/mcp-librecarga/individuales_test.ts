import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { base, cuenta, id, request } from "./handler.fixture.ts";
import { type Invoke, mcp } from "./handler.ts";
import { salidaHerramienta } from "./privacy.ts";
import { listTools, toolCall } from "./tools.ts";

const clasificar = "lc_preparar_clasificacion";
const vincular = "lc_preparar_vinculos_individuales";
const comunes = { clave: id, cuenta, statementId: id, version: 3, motivo: "Declaración del socio" };
const clasificacion = { ...comunes, linea: id, naturaleza: "Préstamo", soporte: "Orden bancaria" };
const par = { linea: id, movimiento: cuenta };
const parejas = { ...comunes, partidas: [par, { linea: cuenta, movimiento: id }] };

Deno.test("Clasificar o emparejar sólo prepara para la revisión de la persona en el ERP", async () => {
  for (const [name, args, accion] of [
    [clasificar, clasificacion, "clasificar"],
    [vincular, parejas, "vinculos_individuales"],
  ] as const) {
    assert(!listTools(false).some(t => t.name === name));
    assertEquals(toolCall(name, args, false), null);
    const herramienta = listTools(true).find(t => t.name === name);
    assert(herramienta && !herramienta.annotations.readOnlyHint);
    const invoke: Invoke = (_digest, action, data) => {
      if (action === "contexto") return Promise.resolve({ data: { preparar: true } });
      if (action === "conectado") return Promise.resolve({ data: { ok: true } });
      assertEquals(action, "preparar");
      assertEquals(data, { ...args, accion });
      return Promise.resolve({ data: { id, cuenta, fecha: "2026-08-04", estado: "pendiente" } });
    };
    const call = (arg: object) => mcp(request("tools/call", { name, arguments: arg }), invoke, base);
    const sal = (await (await call(args)).json()).result.structuredContent;
    assertEquals(sal.estado, "pendiente");
    assertEquals(sal.revision, base + "/tesoreria/conciliacion?cuenta=" + cuenta + "&mes=2026-08&mcp=" + id);
    for (const campo of [{ accion: "aprobar" }, { revisionConfirmada: true }, { paresConfirmados: [par] },
      { motivo: "   " }, { version: 0 }, { importe: 500000 }]) {
      assertEquals((await (await call({ ...args, ...campo })).json()).error.code, -32602);
    }
  }
});

Deno.test("Se exige soporte y cada pareja debe ser única y completa", () => {
  for (const campo of [{ naturaleza: "Traspaso" }, { soporte: "Por revisar" }, { soporte: undefined },
    { historica: true }, { aclaracion: false }]) {
    assertEquals(toolCall(clasificar, { ...clasificacion, ...campo }, true), null);
  }
  for (const partidas of [[], [par, { linea: cuenta, movimiento: cuenta }], [par, { linea: id, movimiento: id }],
    [{ ...par, importe: 2 }], [{ linea: id }], Array.from({ length: 11 }, () => ({
      linea: crypto.randomUUID(), movimiento: crypto.randomUUID(),
    }))]) {
    assertEquals(toolCall(vincular, { ...comunes, partidas }, true), null);
  }
});

Deno.test("Clave y OAuth ocultan texto libre en la propuesta y el acuse sin perder los identificadores", () => {
  const privado = "dato reservado";
  const partida = { ...par, estadoReferencia: "incompleta", referenciaBanco: privado,
    referenciaMovimiento: privado, conceptoMovimiento: privado, motivo: privado };
  for (const oauth of [false, true]) for (const [name, accion] of [
    [clasificar, "clasificar"], [vincular, "vinculos_individuales"],
  ]) {
    for (const tool of [name, "lc_estado"]) {
      const dato = salidaHerramienta(tool, { id, motivo: privado, resumen: {
        accion, referencia: privado, motivo: privado, naturalezaPropuesta: "Préstamo", soportePropuesto: "Orden bancaria",
        partidas: [partida],
      }, acuse: { motivo: privado, vinculos: [{ ...partida, id }] } }, oauth);
      const texto = JSON.stringify(dato);
      assert(!texto.includes(privado));
      for (const campo of ["Préstamo", "Orden bancaria", "incompleta", cuenta]) assert(texto.includes(campo));
    }
  }
});
