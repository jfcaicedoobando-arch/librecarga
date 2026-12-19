import { beforeEach, describe, expect, it, vi } from "vitest";
const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));
import { conciliarConPago } from "../conciliacionVincular";
import { mapConciliacionError } from "../conciliacionErrors";
import { sugerirCandidatosDetalle } from "../sugerirCandidatos";
import { sugerirMovsParaPagoProveedor } from "@/features/cxp/services";
import type { MovimientoBBVA } from "../conciliacion";

const ajuste = { id: "ajuste", es_ajuste: true, monto: 1, moneda: "MXN", fecha_pago: "2026-10-07", referencia: "texto libre", cuenta_bancaria_id: null };
// SAFE-CAST: el sugeridor sólo consume importe, cuenta, fecha y estado del fixture.
const mov = { id: "mov", cargo: 1, abono: 0, fecha: "2026-10-07", cuenta_bancaria_id: "cuenta", estado_conciliacion: "Pendiente",
  cuenta: { moneda: "MXN", deleted_at: null } } as MovimientoBBVA & { cuenta: { moneda: string; deleted_at: null } };
beforeEach(() => { mock.resetResults(); mock.tableCalls.length = 0; });
describe("ajuste no monetario: servicio de vínculo", () => {
  it("traduce el rechazo de la transacción", async () => {
    mock.setRpcResult("conciliar_movimiento_pago", {
      data: null, error: { code: "23514", message: "LC_MOVIMIENTO_AJUSTE_NO_MONETARIO: un ajuste no mueve dinero" },
    });
    await expect(conciliarConPago("mov", "cxp", "ajuste")).rejects.toMatchObject({ code: "LC_MOVIMIENTO_AJUSTE_NO_MONETARIO" });
    expect(mock.tableCalls).toEqual([]);
  });
  it("preserva el código de dominio que devuelve PostgreSQL", () => {
    expect(() => mapConciliacionError({ code: "23514", message: "LC_MOVIMIENTO_AJUSTE_NO_MONETARIO: un ajuste no mueve dinero" }))
      .toThrow(expect.objectContaining({ code: "LC_MOVIMIENTO_AJUSTE_NO_MONETARIO" }));
  });
});

describe("ajustes fuera de los sugeridores en ambos sentidos", () => {
  it("pago→banco consulta la clasificación persistida y no consulta movimientos", async () => {
    mock.setTableResult("pagos_proveedor", { data: ajuste, error: null });
    mock.setTableResult("bbva_movimientos", { data: [mov], error: null });
    const stale = { ...ajuste, es_ajuste: false };
    expect(await sugerirMovsParaPagoProveedor(stale)).toEqual([]);
    expect(mock.tableCalls.some(c => c.table === "bbva_movimientos")).toBe(false);
  });
  it("pago→banco falla cerrado si no puede leer el pago", async () => {
    mock.setTableResult("pagos_proveedor", { data: null, error: { message: "RLS/red" } });
    await expect(sugerirMovsParaPagoProveedor(ajuste)).rejects.toMatchObject({ code: "LC_MOVIMIENTO_PAGO_NO_VERIFICABLE" });
    expect(mock.tableCalls.some(c => c.table === "bbva_movimientos")).toBe(false);
  });
  it("pago→banco conserva el control ordinario, sin clasificar por texto", async () => {
    mock.setTableResult("pagos_proveedor", { data: { ...ajuste, es_ajuste: false, referencia: "Ajuste" }, error: null });
    mock.setTableResult("cuentas_bancarias", { data: [{ id: "cuenta", moneda: "MXN" }], error: null });
    mock.setTableResult("bbva_movimientos", { data: [mov], error: null });
    expect(await sugerirMovsParaPagoProveedor(ajuste)).toHaveLength(1);
  });
  it("pago→banco compara el cargo en USD convertido a la moneda de la cuenta", async () => {
    mock.setTableResult("pagos_proveedor", { data: { ...ajuste, es_ajuste: false }, error: null });
    mock.setTableResult("cuentas_bancarias", { data: [{ id: "cuenta", moneda: "MXN" }], error: null });
    mock.setTableResult("bbva_movimientos", { data: [{ ...mov, cargo: 100 }, { ...mov, id: "convertido", cargo: 1800 }], error: null });
    const resultados = await sugerirMovsParaPagoProveedor({ ...ajuste, monto: 100, moneda: "USD", tipo_cambio_usd: 18 });
    expect(resultados).toMatchObject([{ id: "convertido", moneda_cuenta: "MXN", delta_monto: 0 }]);
  });
  it("banco→pago excluye ajustes antes de contar candidatos o match único", async () => {
    mock.setTableResult("pagos_proveedor", { data: [ajuste], error: null });
    const result = await sugerirCandidatosDetalle(mov, "MXN");
    expect(result).toEqual({ candidatos: [], truncado: false });
    const call = mock.tableCalls.find(c => c.table === "pagos_proveedor")!;
    expect(call.opArgs).toContainEqual(["es_ajuste", false]);
    expect(String(call.opArgs[0])).toContain("es_ajuste");
  });
  it("banco→pago no asume monetario cuando falta el flag", async () => {
    mock.setTableResult("pagos_proveedor", { data: [{ ...ajuste, es_ajuste: null }], error: null });
    expect(await sugerirCandidatosDetalle(mov, "MXN")).toEqual({ candidatos: [], truncado: false });
    expect(mock.tableCalls.some(c => c.table === "bbva_movimientos")).toBe(false);
  });
  it("no consume cupo ni genera ambigüedad con un pago monetario exacto", async () => {
    mock.setTableResult("pagos_proveedor", { data: [ajuste, { ...ajuste, id: "normal", es_ajuste: false, referencia: "Ajuste" }], error: null });
    const result = await sugerirCandidatosDetalle(mov, "MXN");
    expect(result.truncado).toBe(false);
    expect(result.candidatos.map(p => p.pago_id)).toEqual(["normal"]);
  });
});

it.each([0.5, 1])("no sugiere abonos para pagos de %s", async monto => {
  mock.setTableResult("pagos_proveedor", { data: { ...ajuste, es_ajuste: false }, error: null });
  mock.setTableResult("cuentas_bancarias", { data: [{ id: "cuenta", moneda: "MXN" }], error: null });
  mock.setTableResult("bbva_movimientos", { data: [{ ...mov, cargo: 0, abono: 150 }], error: null });
  expect(await sugerirMovsParaPagoProveedor({ ...ajuste, monto })).toEqual([]);
});
it.each([{ es_anticipo_aplicado: true }, { anticipos_aplicaciones: [{ deleted_at: null }] }])(
  "descarta anticipos aplicados en ambos sentidos %j", async datos => {
    const pago = { ...ajuste, es_ajuste: false, ...datos };
    mock.setTableResultOnce("pagos_proveedor", { data: [pago], error: null });
    mock.setTableResultOnce("pagos_proveedor", { data: pago, error: null });
    expect((await sugerirCandidatosDetalle(mov, "MXN")).candidatos).toEqual([]);
    expect(await sugerirMovsParaPagoProveedor(pago)).toEqual([]);
    expect(mock.tableCalls.some(c => c.table === "bbva_movimientos")).toBe(false);
  });
