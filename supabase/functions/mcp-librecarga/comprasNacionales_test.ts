import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { type Invoke, mcp } from "./handler.ts";
import { catalogoOperaciones } from "./operaciones.ts";
import { base, cuenta, id, request } from "./handler.fixture.ts";

const revision = "3".repeat(64);
const motivo = "Inferencia por BL de prueba y cinco unidades del expediente";
const comunes = { clave: id, embarque: cuenta, motivo };
const captura = {
  ...comunes, proveedor: id, costo: cuenta, categoria: id, fecha: "2026-08-03", moneda: "USD",
  cantidad: 5, unitario: "12.00", tipoCambio: "18.5321", referencia: "BL-SINTETICO",
  soporte: "BL-SINTETICO", origen: "inferencia",
};
const aplicar = { ...comunes, factura: id, anticipo: cuenta, importe: "60.00" };
const saldos = {
  antes: { saldoFactura: "60.00", saldoAnticipo: "60.00", saldoCuenta: "1000.00" },
  despues: { saldoFactura: "0.00", saldoAnticipo: "0.00", saldoCuenta: "1000.00" },
};
const vista = {
  id, revision, familia: "operativa", estado: "pendiente", embarque: cuenta, expediente: "TEST351",
  creada: "2026-10-01T18:00:00Z", vence: "2026-10-01T18:30:00Z", elegible: true,
  bloqueos: [], observaciones: [], contenedores: [], sinComprobar: [], sello: "privado",
};
const acciones = [
  ["capturar_nacional", "captura_no_fiscal", "capturar_compra_no_fiscal", "CAPTURAR COMPRA NO FISCAL", captura],
  ["aprobar_inicial", "aprobacion_inicial", "aprobar_compra_inicial", "APROBAR COMPRA INICIAL", { ...comunes, factura: id }],
  ["aplicar_remanente", "remanente_anticipo", "aplicar_remanente_anticipo", "APLICAR REMANENTE", aplicar],
] as const;

function cliente(permiso: string, scope = true, alterar = {}, bloqueo?: string) {
  const pasos: string[] = [];
  const canal: Invoke = (_, paso, datos) => {
    pasos.push(paso);
    if (paso === "contexto") return Promise.resolve({ data: { permisos: [permiso] } });
    if (paso === "preparar") assertEquals(datos.accion, permiso);
    if (paso === "insumos_compra") return Promise.resolve({ data: {
      embarque: cuenta, blMaster: "BL-SINTETICO", categorias: [{ id, nombre: "Carga" }],
      documentos: [{ id, nombre: "Soporte", archivo: "privado" }],
    } });
    if (paso === "remanentes") return Promise.resolve({ data: {
      embarque: cuenta, proveedor: id, anticipos: [{ anticipo: id, estado: "parcial", moneda: "USD",
        fechaBanco: "2026-09-02", cuenta, conciliado: !bloqueo, original: "495", aplicado: "435", disponible: "60",
        ...(bloqueo ? { posibleDuplicado: true } : {}),
        tipoCambio: "18", aplicaciones: [], sello: "privado" }],
    } });
    const aplicar = permiso === "aplicar_remanente";
    if (paso === "preparar" && bloqueo) return Promise.resolve({ data: {
      ...vista, ...datos, accion: permiso, estado: "devuelta", elegible: false, bloqueos: [bloqueo],
    } });
    const previo = aplicar ? {
      ...saldos, anticipo: cuenta, movimiento: id, vinculo: id, cuenta, proveedor: id, factura: id,
      original: "495", moneda: "USD", tipoCambio: "18.5321", fechaBanco: "2026-09-02", fechaAplicacion: "2026-09-02",
      linea: cuenta, statementId: id, versionDocumento: 1, importe: "60.00",
    } : { ...captura, total: 60, saldo: 60, fiscal: false, aprobacion: "pendiente",
      ...(permiso === "aprobar_inicial" ? { factura: id, vinculo: id } : {}) };
    const anterior = { ...vista, accion: permiso, ...previo };
    if (paso === "preparar") return Promise.resolve({ data: anterior });
    return Promise.resolve({ data: { ...anterior, estado: "registrada", elegible: false, acuse: {
      ...previo, id, embarque: cuenta, canal: "mcp", accion: permiso, factura: id, vinculo: id, sello: "privado",
      ...(aplicar ? { estadoEmbarque: "Cerrado", aplicacion: id, pago: cuenta,
        cierre: { automatico: true, registro: id, bloqueos: [], snapshot: "privado" } }
        : { aprobacion: permiso === "aprobar_inicial" ? "aprobada" : "pendiente" }),
      ...alterar,
    } } });
  };
  const conexion: Invoke = () => Promise.resolve({ data: { preparar: true, lecturas: [], revisionLecturas: id } });
  const pedir = async (name?: string, args: object = {}) => {
    const req = request(name ? "tools/call" : "tools/list", name ? { name, arguments: args } : {});
    const r = await mcp(req, conexion, base, {
      write: true, profileId: id, challenge: "Bearer", operaciones: scope, tools: t => t,
      lecturas: { modular: false, nombres: [], revision: id },
    }, { operaciones: canal });
    const body = await r.json();
    assert(!JSON.stringify(body).includes("privado"));
    return body;
  };
  return { pedir, pasos };
}

for (const [permiso, preparacion, nombre, autorizacion, campos] of acciones) {
  Deno.test("Compras exige la facultad, vista y decisión específica de " + permiso, async () => {
    const { pedir, pasos } = cliente(permiso);
    const preparar = "lc_preparar_" + preparacion, decidir = "lc_" + nombre;
    const tools = (await pedir()).result.tools;
    const buscar = (n: string) => tools.find((t: { name: string }) => t.name === n);
    assert(buscar(preparar) && buscar(decidir).annotations.destructiveHint);
    assert(!buscar("lc_reaprobar_factura_proveedor") && !buscar("lc_cerrar_embarque"));
    for (const [otro, prep, ejec] of acciones) {
      if (otro === permiso) continue;
      assert(!buscar("lc_preparar_" + prep) && !buscar("lc_" + ejec));
    }
    const propuesta = (await pedir(preparar, campos)).result.structuredContent;
    assertEquals(propuesta.revision, revision);
    if (permiso === "aplicar_remanente") assertEquals(propuesta.antes, saldos.antes);
    const autorizada = { id, revision, autorizacion };
    for (const extra of [{ autorizacion: "SI" }, { actor: id }, { revision: "1" }, { forzar: true }]) {
      assertEquals((await pedir(decidir, { ...autorizada, ...extra })).error.code, -32602);
    }
    assert(!pasos.includes(permiso));
    const resultado = (await pedir(decidir, autorizada)).result.structuredContent;
    if (permiso === "aplicar_remanente") {
      assertEquals(resultado.acuse.despues, saldos.despues);
      assertEquals(resultado.acuse.cierre, { automatico: true, registro: id, bloqueos: [] });
    } else assertEquals(resultado.acuse.factura, id);
    for (const error of [{ factura: "" }, { tipoCambio: "19" }, { accion: "cerrar" }]) {
      const ajeno = cliente(permiso, true, error);
      assert((await ajeno.pedir(decidir, autorizada)).result.isError);
    }
    const recuperada = (await pedir("lc_estado", { id, familia: "operativa" })).result.structuredContent;
    assertEquals(recuperada.acuse, resultado.acuse);
    assertEquals(pasos.filter(p => p === permiso).length, 1);
    assertEquals((await cliente(permiso, false).pedir(decidir, autorizada)).error.code, -32602);
  });
}

Deno.test("El buzón y el origen repetido devuelven una vista bloqueada sin proyectar saldos", async () => {
  for (const [permiso, preparacion, , , campos] of acciones) {
    const anticipo = permiso === "aplicar_remanente";
    const bloqueo = anticipo ? "posible_duplicado" : "revisar_buzon";
    const { pedir } = cliente(permiso, true, {}, bloqueo);
    const salida = (await pedir("lc_preparar_" + preparacion, campos)).result.structuredContent;
    assertEquals(salida.bloqueos, [bloqueo]);
    assertEquals(salida.elegible, false);
    assert(!salida.despues && !salida.acuse);
    if (anticipo) {
      const r = await pedir("lc_consultar_remanentes_anticipo", { proveedor: id, embarque: cuenta });
      const [origen] = r.result.structuredContent.anticipos;
      assertEquals(origen.posibleDuplicado, true);
      assertEquals(origen.conciliado, false);
    }
  }
});

Deno.test("Soporte, precisión e identidad de la operación se validan antes del envío", async () => {
  const { pedir, pasos } = cliente("capturar_nacional");
  for (const extra of [{ xml: "x" }, { uuid: id }, { iva: 16 }, { cantidad: 0 }, { origen: "documento" },
    { tipoCambio: "0" }, { unitario: "12.001" }, { soporte: "" }, { motivo: "ok" }, { fecha: "2026-02-30" }]) {
    assertEquals((await pedir("lc_preparar_captura_no_fiscal", { ...captura, ...extra })).error.code, -32602);
  }
  assert(!pasos.includes("preparar"));
  const insumos = await pedir("lc_insumos_compra_no_fiscal", { embarque: cuenta });
  assertEquals(insumos.result.structuredContent.documentos, [{ id, nombre: "Soporte" }]);
  const filtro = { proveedor: id, embarque: cuenta };
  assertEquals((await pedir("lc_consultar_remanentes_anticipo", filtro)).error.code, -32602);
  const remanente = cliente("aplicar_remanente");
  const consulta = await remanente.pedir("lc_consultar_remanentes_anticipo", filtro);
  assertEquals(consulta.result.structuredContent.anticipos[0].disponible, "60");
  for (const importe of [60, "0", "1e2", "60.006", "-5"]) {
    assertEquals((await remanente.pedir("lc_preparar_remanente_anticipo", { ...aplicar, importe })).error.code, -32602);
  }
});

Deno.test("una conexión puede revisar notas y aprobar compras sin recibir otras facultades", async () => {
  const permisos = ["atribuir_nc", "aprobar_inicial"];
  const catalogo = () => catalogoOperaciones(() => Promise.resolve({ data: { permisos } }), "");
  const nombres = (await catalogo()).map(t => t.name).sort();
  assertEquals(nombres, [
    "lc_aprobar_compra_inicial", "lc_confirmar_vinculos_nc", "lc_preparar_aprobacion_inicial", "lc_revisar_vinculos_nc",
  ]);
  permisos.push("vincular", "reaprobar", "cerrar", "capturar_nacional", "aplicar_remanente");
  const activas = await catalogo();
  assertEquals(new Set(activas.map(t => t.name)).size, 14);
  assertEquals(activas.filter(t => t.annotations.readOnlyHint).map(t => t.name).sort(), [
    "lc_consultar_remanentes_anticipo", "lc_insumos_compra_no_fiscal", "lc_revisar_vinculos_nc",
  ]);
  assertEquals(activas.filter(t => t.annotations.destructiveHint).length, 7);
});
