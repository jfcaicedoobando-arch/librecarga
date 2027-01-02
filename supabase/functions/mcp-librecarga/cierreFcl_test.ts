import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { alertas } from "./alertas.ts";
import { lecturaProveedor } from "./campos.ts";
import { mcp, type Invoke } from "./handler.ts";
import { request } from "./handler.fixture.ts";

const id = "99a93a7a-ec54-4124-ac77-f0b893a4421a";
const filtros = { sinResponsableActivo: true, soloSinBloqueosCierre: true };

Deno.test("Los filtros de revisión funcionan juntos y rechazan valores ambiguos", () => {
  assertEquals(alertas.schema.parse(filtros), filtros);
  for (const extra of [{ responsable: id }, { sinResponsableActivo: "true" }, { soloSinBloqueosCierre: 1 },
    { usuario: id }, { organization_id: id }, { forzar: true }]) {
    assert(!alertas.schema.safeParse({ ...filtros, ...extra }).success);
  }
});

Deno.test("El lote acepta de 1 a 50 UUID y conserva la primera aparición de cada ID", () => {
  const otro = "c93f86b4-72e0-4d6a-a79a-c52091f436ad";
  const minimo = "00000000-0000-0000-0000-000000000000";
  const maximo = "ffffffff-ffff-ffff-ffff-ffffffffffff";
  assertEquals(alertas.schema.parse({ embarques: [id.toUpperCase(), otro, id], ...filtros }), {
    embarques: [id, otro], ...filtros,
  });
  assertEquals(alertas.schema.parse({ embarques: [minimo, maximo.toUpperCase(), maximo] }), {
    embarques: [minimo, maximo],
  });
  assertEquals(alertas.schema.parse({ embarques: Array(50).fill(id) }), { embarques: [id] });
  for (const entrada of [
    { embarques: [] }, { embarques: [id, "invalido"] }, { embarques: Array(51).fill(id) },
    { embarques: ["99a93a7a-ec54-9124-ac77-f0b893a4421a"] },
    { embarques: ["99a93a7a-ec54-4124-0c77-f0b893a4421a"] },
    { embarques: [id], embarque: id }, { embarques: [id], cursor: `${"0".repeat(64)}:1` },
  ]) {
    assert(!alertas.schema.safeParse(entrada).success);
  }
});

Deno.test("El MCP consulta diez UUID en una lectura y conserva el detalle de una respuesta parcial", async () => {
  const ids = Array.from({ length: 10 }, (_, i) => `ae2752ba-b4b0-43e0-8e51-${String(i).padStart(12, "0")}`);
  const perfil = { preparar: false, modular: true, revisionLecturas: id, lecturas: [alertas.name] };
  const contenedor = { id, faltaDescarga: true, faltaDevolucion: false };
  const fila = {
    expediente: "ELLAB001", responsable: null, eta: null, diasSinSeguimiento: null,
    demorasPendientes: 0, bloqueos: null,
  };
  const activa = {
    ...fila, id: ids[0], estado: "Entregado", motivos: ["documentos"], faltantes: 1,
    documentos: [id], fechasContenedor: [contenedor], bloqueos: ["docs_completos"],
  };
  const cerrada = {
    ...fila, id: ids[1], expediente: "ELLAB002", estado: "Cerrado", motivos: [], faltantes: 0,
    documentos: [], fechasContenedor: [],
  };
  const lecturas: unknown[] = [];
  const invoke: Invoke = async (_hash, accion, datos) => {
    if (accion === "contexto") return { data: perfil };
    if (accion === "conectado") return { data: { ok: true } };
    assertEquals(accion, "lectura");
    lecturas.push(datos);
    return { data: {
      corte: "2026-10-18", zonaHoraria: "America/Mexico_City", total: 2, siguienteCursor: null,
      resumen: { expedientes: 2, alertas: 1, activos: 1 }, filas: [activa, cerrada], noDisponibles: ids.slice(2),
    } };
  };

  const listado = await mcp(request("tools/list"), invoke);
  const { inputSchema } = (await listado.json()).result.tools[0];
  const entradaLote = inputSchema.properties.embarques;
  assertEquals([entradaLote.type, entradaLote.minItems, entradaLote.maxItems], ["array", 1, 50]);
  assertEquals(entradaLote.items.format, "uuid");
  assert(new RegExp(entradaLote.items.pattern).test("FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF"));

  const llamada = await mcp(request("tools/call", {
    name: alertas.name, arguments: { embarques: [ids[0].toUpperCase(), ...ids] },
  }), invoke);
  assertEquals(lecturas, [{ nombre: alertas.name, revision: id, filtros: { embarques: ids } }]);
  const salida = (await llamada.json()).result.structuredContent;
  assertEquals(salida.noDisponibles, ids.slice(2));
  assertEquals(salida.siguienteCursor, null);
  assertEquals(salida.filas, [
    { ...activa, url: `https://librecarga.com/embarques/${ids[0]}?tab=documentos` },
    { ...cerrada, url: `https://librecarga.com/embarques/${ids[1]}` },
  ]);
});

Deno.test("Una reapertura informa la fecha pendiente sin revelar datos financieros ni soportes", () => {
  const caja = { id, faltaDescarga: false, faltaDevolucion: true };
  const fila = {
    id, expediente: "ELLAB001", estado: "EIR", responsable: null, eta: null,
    diasSinSeguimiento: 1, motivos: ["reapertura", "cierre"], faltantes: 0, documentos: [],
    demorasPendientes: 0, bloqueos: ["contenedores_fechas_completas"],
    fechasContenedor: [{ ...caja, archivo: "privado" }], monto: "privado", notas: "privado",
  };
  const r = alertas.salida({
    corte: "2026-10-18", zonaHoraria: "America/Mexico_City", total: 1, siguienteCursor: null,
    resumen: { expedientes: 1, alertas: 2, activos: 1 }, filas: [fila],
  }, "https://example.test");
  assert(!JSON.stringify(r).includes("privado"));
  assertEquals((r.filas as Record<string, unknown>[])[0].fechasContenedor, [caja]);
});

Deno.test("El expediente conserva el origen de cada partida aun cuando falte el movimiento", () => {
  const pagos = [
    { ajuste: false, anticipoAplicado: true, movimiento: null },
    { ajuste: true, anticipoAplicado: false, movimiento: null },
    { ajuste: false, anticipoAplicado: false, movimiento: null },
  ];
  const result = lecturaProveedor("lc_expediente_factura_proveedor", {
    pagos: pagos.map(p => ({ ...p, notas: "privado" })),
  });
  assertEquals(result, { costos: [], pagos });
  const contenedor = { id, fechaDescarga: "2026-06-01", fechaDevolucion: null };
  const detalle: Record<string, unknown> | undefined = lecturaProveedor("lc_consultar_embarque", {
    fechasFclAplican: true, contenedores: [{ ...contenedor, archivo: "privado" }],
  });
  assertEquals(detalle, { fechasFclAplican: true, contenedores: [contenedor], costos: [], facturas: [], entrantes: [] });
});
