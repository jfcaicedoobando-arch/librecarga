import { beforeEach, expect, it, vi } from "vitest";
import { AuthOperationChangedError, revokeAuthOperations } from "@/lib/auth/authOperationScope";
import { contarAuxiliar, correspondeAuxiliar } from "../../domain/alcanceConciliacion";
import { auxiliarCsv } from "../auxiliarCsv";
import { listarMovimientos, sugerirCandidatosDetalle } from "../conciliacion";
import { contarMovimientosPendientes } from "../movimientosPendientes";
import { buscarPagosMultiples } from "../pagosMultiples";
import { conIndicadoresAuxiliar } from "../repAuxiliar";
import { fetchEstadoCuentaBancario } from "../estadoCuenta";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

const id = (i: number) => "aa000000-0000-4000-8000-" + String(i).padStart(12, "0");
const cuenta = { cuenta_bancaria_id: id(10) };
const pago = {
  ...cuenta, organization_id: id(11), id: id(1), estado_conciliacion: "Pendiente",
  fecha: "2026-12-07", referencia: "SPEI PRUEBA", concepto: "QUIMCELT 848 y 957", cargo: 0, abono: 63220,
};
const otro = { ...pago, id: id(2), concepto: "Otra entrada", abono: 63000 };
const rep = { movimiento: pago.id, folio: "P241" };
const rpc = "banco_reps_agrupados";
const reintegros = "banco_reintegros_conciliados";
const evergreen = { ...otro, id: id(3), concepto: "EVERGREEN BBVA 9430" };
const reintegro = { movimiento: evergreen.id };

beforeEach(() => {
  mock.resetResults();
  mock.tableCalls.length = 0;
  mock.rpcCalls.length = 0;
  mock.setRpcResult(reintegros, { data: [], error: null });
  mock.setRpcResult(rpc, { data: [], error: null });
});

it("Evergreen 63,000 sólo sale de pendientes con el vínculo confirmado, sin cobro ni afectar un abono igual", async () => {
  mock.setTableResult("bbva_movimientos", { data: [evergreen, otro, pago], error: null });
  mock.setRpcResult(rpc, { data: [rep], error: null });
  expect(await listarMovimientos({ ...cuenta, estado: "Pendiente" })).toEqual([evergreen, otro]);
  mock.setRpcResult(reintegros, { data: [reintegro], error: null });
  const filas = await listarMovimientos(cuenta);
  const [fila] = filas;
  expect(fila).toEqual({ ...evergreen, reintegroConciliado: true });
  expect(contarAuxiliar(filas)).toMatchObject({ total_movimientos: 3, conciliados: 2, pendientes: 1, abonos_pendientes: 63000 });
  expect(await listarMovimientos({ ...cuenta, estado: "Pendiente" })).toEqual([otro]);
  expect(await listarMovimientos({ ...cuenta, estado: "Conciliado" })).toEqual([fila, filas[2]]);
  expect(auxiliarCsv(filas, "MXN", "Diciembre").match(/Reintegro conciliado/g)).toHaveLength(1);
  expect(await sugerirCandidatosDetalle(fila)).toEqual({ candidatos: [], truncado: false });
  expect((await buscarPagosMultiples(fila)).pagos).toBeUndefined();
  expect(mock.tableCalls.every(c => c.table === "bbva_movimientos" && c.ops.includes("select"))).toBe(true);
  expect(mock.rpcCalls.every(c => c.fn === rpc || c.fn === reintegros)).toBe(true);
});

it("el estado de cuenta conserva el saldo y el único apunte de Evergreen incluso tras revertir el vínculo", async () => {
  mock.setRpcResult("estado_cuenta_bancario", { data: {
    alias: "BBVA 9430", saldo_inicial: 100, total_entradas: 63000, saldo_final: 63100, movimientos: [evergreen],
  }, error: null });
  const leer = () => fetchEstadoCuentaBancario(cuenta.cuenta_bancaria_id, "2026-12-01", "2026-12-31");
  mock.setRpcResult(reintegros, { data: [reintegro], error: null });
  const estado = await leer();
  expect(estado).toMatchObject({ total_entradas: 63000, saldo_final: 63100,
    movimientos: [{ id: evergreen.id, estado_conciliacion: "Pendiente", reintegroConciliado: true }] });
  mock.setRpcResult(reintegros, { data: [], error: null });
  const revertido = await leer();
  expect(revertido.saldo_final).toBe(estado.saldo_final);
  expect(revertido.movimientos).toMatchObject([{ id: evergreen.id, abono: 63000, estado_conciliacion: "Pendiente" }]);
  expect(revertido.movimientos[0].reintegroConciliado).toBeUndefined();
});

it("Quimcelt sale de los pendientes, conserva el apunte original y exporta el folio una sola vez", async () => {
  mock.setTableResult("bbva_movimientos", { data: [pago, otro], error: null });
  mock.setRpcResult(rpc, { data: [rep], error: null });
  const filas = await listarMovimientos(cuenta);
  expect(mock.rpcCalls).toEqual([rpc, reintegros].map(fn => ({ fn, args: { p_movimientos: [pago.id, otro.id] } })));
  const resumen = contarAuxiliar(filas);
  expect(resumen).toMatchObject({ total_movimientos: 2, conciliados: 1, pendientes: 1, abonos_pendientes: 63000 });
  expect(filas[0]).toEqual({ ...pago, repAgrupado: { folio: "P241" } });
  expect(filas.filter(m => correspondeAuxiliar(m, "Pendiente", "abono"))).toEqual([otro]);
  expect(await listarMovimientos({ ...cuenta, estado: "Pendiente" })).toEqual([otro]);
  expect(await listarMovimientos({ ...cuenta, estado: "Conciliado" })).toEqual([filas[0]]);
  expect(auxiliarCsv(filas, "MXN", "Diciembre").match(/Cobrado · REP P241/g)).toHaveLength(1);
  expect(mock.tableCalls.every(c => c.table === "bbva_movimientos" && c.ops.includes("select"))).toBe(true);
});

it.each([null, "P241"])("no busca pagos simples o múltiples para el abono protegido (%s)", async folio => {
  mock.setTableResult("bbva_movimientos", { data: [pago], error: null });
  mock.setRpcResult(rpc, { data: [{ ...rep, folio }], error: null });
  const [fila] = await listarMovimientos(cuenta);
  expect(contarAuxiliar([fila]).pendientes).toBe(folio ? 0 : 1);
  expect(await sugerirCandidatosDetalle(fila)).toEqual({ candidatos: [], truncado: false });
  expect((await buscarPagosMultiples(fila)).pagos).toBeUndefined();
  expect(mock.tableCalls).toHaveLength(1);
});

it("descarta la lectura si cambia la sesión antes de enviar IDs o al recibir los indicadores", async () => {
  mock.setTableResult("bbva_movimientos", { data: [evergreen], error: null });
  const lectura = listarMovimientos(cuenta);
  revokeAuthOperations();
  await expect(lectura).rejects.toBeInstanceOf(AuthOperationChangedError);
  expect(mock.rpcCalls).toHaveLength(0);
  const indicadores = conIndicadoresAuxiliar([evergreen]);
  revokeAuthOperations();
  await expect(indicadores).rejects.toBeInstanceOf(AuthOperationChangedError);
});

it("agrupa hasta 500 abonos pendientes por llamada y no envía cargos", async () => {
  const filas = Array.from({ length: 501 }, (_, i) => ({ ...pago, id: id(i + 1) }));
  mock.setRpcResult(rpc, { data: [], error: null });
  await conIndicadoresAuxiliar([...filas, { ...otro, id: "cargo", cargo: 12, abono: 0 }]);
  for (const fn of [rpc, reintegros]) {
    expect(mock.rpcCalls.filter(c => c.fn === fn)).toEqual([
      { fn, args: { p_movimientos: filas.slice(0, 500).map(f => f.id) } },
      { fn, args: { p_movimientos: [id(501)] } },
    ]);
  }
});

it.each([null, [rep, rep], [{ ...rep, movimiento: otro.id }], [{ ...rep, folio: "" }]].map(data => ({ data })))(
  "no presenta el depósito como disponible con una respuesta inválida %j", async ({ data }) => {
    mock.setRpcResult(rpc, { data, error: null });
    await expect(conIndicadoresAuxiliar([pago])).rejects.toThrow();
  },
);

it.each([null, [reintegro, reintegro], [{ movimiento: otro.id }]].map(data => ({ data })))(
  "rechaza una respuesta de reintegros incompleta, duplicada o ajena %j", async ({ data }) => {
    mock.setRpcResult(reintegros, { data, error: null });
    await expect(conIndicadoresAuxiliar([evergreen])).rejects.toThrow();
  },
);

it("rechaza un reintegro simultáneo con un REP para el mismo movimiento", async () => {
  mock.setRpcResult(rpc, { data: [rep], error: null });
  mock.setRpcResult(reintegros, { data: [{ movimiento: pago.id }], error: null });
  await expect(conIndicadoresAuxiliar([pago])).rejects.toThrow();
});

it("el conteo del tablero usa el mismo criterio y los fallos no se presentan como cero", async () => {
  mock.setRpcResult("banco_contar_pendientes_pago", { data: 1, error: null });
  expect(await contarMovimientosPendientes()).toBe(1);
  const error = new Error("No disponible");
  mock.setRpcResult("banco_contar_pendientes_pago", { data: null, error });
  mock.setRpcResult(rpc, { data: null, error });
  await expect(contarMovimientosPendientes()).rejects.toThrow("No disponible");
  await expect(conIndicadoresAuxiliar([pago])).rejects.toThrow("No disponible");
  mock.setRpcResult(rpc, { data: [], error: null });
  mock.setRpcResult(reintegros, { data: null, error });
  await expect(conIndicadoresAuxiliar([evergreen])).rejects.toThrow("No disponible");
});
