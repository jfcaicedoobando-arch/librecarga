import { cotejarCuenta, verificarPermiso } from "./navegador.mjs";
import assert from "node:assert/strict";
import catalogo from "../../../supabase/functions/mcp-librecarga/catalogo.fixture.json" with { type: "json" };
import { conexion, seleccion } from "./cliente.mjs";
import { cuentaA, cuentaB } from "./semilla.mjs";
import { sql } from "../local-docker.mjs";

const nombres = async c => (await c.listar()).map(t => t.name).sort();
const cuentas = "lc_cuentas";

export async function comunes(ctx) {
  let lectura, modular, segunda, oauth;
  const caso = ctx.probar;
  const esperado = { cuentas: [{ id: cuentaA, moneda: "MXN", ultimos: "0141" }] };
  await caso("B01", async () => {
    lectura = await conexion(ctx, ctx.admin, "lectura");
    modular = await conexion(ctx, ctx.admin);
    segunda = await conexion(ctx, ctx.otra);
    const prepara = await conexion(ctx, ctx.admin, "preparacion");
    const originales = [...catalogo.lectura, ...catalogo.preparacion];
    assert.deepEqual(await nombres(lectura), [...catalogo.lectura].sort());
    assert.deepEqual(await nombres(prepara), originales.sort());
    assert.deepEqual(await nombres(modular), []);
    assert.equal(sql("lc", "SELECT count(*) FROM public.mcp_accesos WHERE rep_fiscal OR rep_agrupado"), "0");
    await prepara.revocar();
    return { lectura: catalogo.lectura, preparacionAdicional: catalogo.preparacion,
      fiscalAisladoEnPerfilB: catalogo.rep, limitadas: [] };
  });
  await caso("B02", async () => {
    const restringido = await conexion(ctx, ctx.operador);
    await modular.habilitar([cuentas]);
    assert.deepEqual(await nombres(modular), [cuentas]);
    assert.deepEqual(await nombres(segunda), []);
    await segunda.habilitar([cuentas], ctx.admin, 403);
    await restringido.habilitar([cuentas], ctx.admin, 403);
    await restringido.habilitar([cuentas], ctx.operador, 403);
    assert.deepEqual(await nombres(restringido), []);
    await modular.habilitar([]);
    assert.deepEqual(await nombres(modular), []);
    await modular.leer(cuentas, {}, { rpc: -32602 });
    const captura = await verificarPermiso(ctx, modular);
    assert.deepEqual(await nombres(modular), [cuentas]);
    await restringido.revocar();
    return { captura, permitida: "A", denegadas: ["B", "coordinador_logistico"], bajaInmediata: true };
  });
  await caso("B03", async () => {
    const t = await modular.listar();
    assert.equal(t.length, 1);
    assert.deepEqual(t[0].annotations, { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
    const data = await modular.leer(cuentas);
    assert.deepEqual(data, esperado);
    for (const name of ["lc_preparar", "lc_timbrar_sustituto_rep", "lc_transferir_reps_librepaq"]) {
      await modular.leer(name, {}, { rpc: -32602 });
    }
    return data;
  });
  await caso("B04", async () => {
    oauth = await conexion(ctx, ctx.admin, "oauth");
    assert.deepEqual(await nombres(oauth), [...catalogo.lectura,"lc_perfil"].sort());
    assert.deepEqual(await oauth.leer("lc_perfil"), { id: oauth.id });
    const a = await lectura.leer(cuentas), b = await oauth.leer(cuentas);
    assert.deepEqual(b.cuentas.map(({ id, moneda, ultimos }) => ({ id, moneda, ultimos })), esperado.cuentas);
    assert.deepEqual(a.cuentas.map(({ id, moneda, ultimos }) => ({ id, moneda, ultimos })), esperado.cuentas);
    return { equivalentes: esperado.cuentas, exclusiva: "lc_perfil" };
  });
  await caso("B05", async () => {
    for (const c of [oauth, lectura]) {
      assert((await nombres(c)).includes(cuentas));
      await c.revocar();
      await c.leer(cuentas, {}, { http: 401 });
    }
    return { revocadas: ["clave","oauth"], http: 401 };
  });
  await caso("B06", async () => {
    await segunda.habilitar([cuentas], ctx.otra);
    const activa = seleccion(modular);
    const primera = await activa.leer(cuentas, {}, { alEnviar: () => activa.cambiar(segunda) });
    assert.deepEqual(primera, { descartado: true });
    const b = await activa.leer(cuentas);
    assert.deepEqual(b, { cuentas: [{ id: cuentaB, moneda: "MXN", ultimos: "0252" }] });
    return { anterior: primera, vigente: b };
  });
  await caso("B07", async () => {
    const a = await modular.leer(cuentas);
    assert.equal(sql("lc", "SELECT count(DISTINCT organization_id) FROM public.cuentas_bancarias WHERE alias LIKE 'F-990%'"), "2");
    assert.deepEqual(a, esperado);
    assert(!JSON.stringify(a).includes(cuentaB));
    await modular.leer(cuentas, { org: ctx.otra.org }, { rpc: -32602 });
    const b = await segunda.leer(cuentas);
    const capturas = [
      await cotejarCuenta(ctx, ctx.admin, a.cuentas[0], "1234560252", 1280),
      await cotejarCuenta(ctx, ctx.otra, b.cuentas[0], "1234560141", 360),
    ];
    return { ...a, capturas };
  });
  await caso("B08", async () => {
    const c = await conexion(ctx, ctx.admin, "lectura");
    const datos = await c.leer("lc_consultar_banco", { cuenta: cuentaA, inicio: "2026-11-30", fin: "2026-11-01" },
      { error: "MCP_RANGO" });
    assert.equal(datos.nextAction, "narrow");
    const invalido = await modular.leer(cuentas, { cursor: "distinto" }, { rpc: -32602 });
    assert.match(invalido.message, /sin cursor/);
    assert.deepEqual(await modular.leer(cuentas), esperado);
    await c.revocar();
    return { codigo: datos.error, recuperar: invalido.message };
  });
  await caso("B09", async () => {
    const r = await modular.enviar("tools/call", { name: cuentas, arguments: {} });
    assert.deepEqual(r.structuredContent, esperado);
    assert.doesNotMatch(JSON.stringify(r), /https?:|emitir|Instrucci|1234560141|@/i);
    return r.structuredContent;
  });
  await caso("B10", async () => {
    const perdido = await modular.leer(cuentas);
    const repetido = await modular.leer(cuentas);
    assert.deepEqual(perdido, repetido);
    assert.deepEqual(repetido, esperado);
    return repetido;
  });
  await modular.revocar();
  await segunda.revocar();
}
