import { beforeEach, describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  permisos: { canEdit: true, canRegistrarCobro: true, canEmitirFactura: true, role: "contador" },
  deletedAt: null as string | null | undefined,
  pagos: [] as Array<{ monto_aplicado_factura: number; estado_rep: string }>,
  saldo: { data: 95, isError: false, isLoading: false, refetch: vi.fn() },
  notas: { data: [{ monto: 58 }], isError: false, isLoading: false, refetch: vi.fn() },
}));
vi.mock("@/hooks/shared", () => ({ usePermissions: () => mocks.permisos }));
vi.mock("../index", () => ({
  useFactura: () => ({ data: { deleted_at: mocks.deletedAt, id: "f1", total: 116, estado: "Emitida", uuid_fiscal: "uuid", fecha_emision: "2026-10-03" }, isLoading: false, refetch: vi.fn() }),
  usePagosFactura: () => ({ data: mocks.pagos, isError: false, isLoading: false, refetch: vi.fn() }),
}));
vi.mock("../useSaldoFactura", () => ({
  useNotasCreditoAplicadas: () => mocks.notas,
  useSaldoFacturaServidor: () => mocks.saldo,
}));
vi.mock("../useAcuseCancelacion", () => ({ useAcuseCancelacion: () => ({}) }));
vi.mock("../useDescargarCfdi", () => ({ useDescargarCfdi: () => vi.fn() }));
vi.mock("../useConceptosFactura", () => ({ useConceptosFactura: () => ({ data: [] }) }));
vi.mock("../useEliminarBorradorFactura", () => ({ useEliminarBorradorFactura: () => ({ eliminar: vi.fn(), isPending: false }) }));
vi.mock("../useTimbrarRep", () => ({ useTimbrarRep: () => ({}) }));
import { useFacturaDetalleController } from "../useFacturaDetalleController";

describe("detalle de factura: saldo del servidor y cobros vigentes", () => {
  beforeEach(() => {
    mocks.permisos.canEmitirFactura = true;
    mocks.permisos.role = "contador";
    mocks.deletedAt = null;
    mocks.saldo.data = 95; mocks.saldo.isError = false; mocks.saldo.isLoading = false;
    mocks.pagos = []; vi.clearAllMocks();
  });
  it.each([["tesorero", false, false], ["ejecutivo_cobranza", false, true], ["contador", true, true]] as const)(
    "aplica la misma autorización de revisión del REP para el enlace y el historial de %s", (rol, emite, revisa) => {
      mocks.permisos.role = rol;
      mocks.permisos.canEmitirFactura = emite;
      const { result } = renderHook(() => useFacturaDetalleController("f1"));
      expect(result.current.puedeRevisarRep).toBe(revisa);
      expect(result.current.puedeEmitir).toBe(emite);
    },
  );
  it.each(["2026-10-10T10:00:00Z", undefined])("baja/vigencia desconocida %s bloquea operaciones sin alterar permisos ni lectura", (deletedAt) => {
    mocks.deletedAt = deletedAt;
    const { result } = renderHook(() => useFacturaDetalleController("f1"));
    expect(result.current.factura?.id).toBe("f1");
    expect(result.current.saldo).toBe(95);
    expect(result.current.canEdit).toBe(true);
    expect(result.current.puedeEmitir).toBe(true);
    expect(result.current.flags.puedeRegistrarPago).toBe(false);
    expect(result.current.flags.puedeSustituirCfdi).toBe(false);
    expect(result.current.flags.puedeRefacturarReceptor).toBe(false);
  });
  it("no vuelve a restar NC nominales cuando el servidor trae otra conversión", () => {
    const { result } = renderHook(() => useFacturaDetalleController("f1"));
    expect(result.current.saldo).toBe(95);
    expect(result.current.totalPagado).toBe(0);
    expect(result.current.flags.puedeRegistrarPago).toBe(true);
    result.current.refetchSaldo();
    expect(mocks.saldo.refetch).toHaveBeenCalledOnce();
  });
  it("espera al saldo canónico y bloquea cobros mientras carga", () => {
    mocks.saldo.isLoading = true;
    const { result } = renderHook(() => useFacturaDetalleController("f1"));
    expect(result.current.isLoading).toBe(true);
    expect(result.current.flags.puedeRegistrarPago).toBe(false);
  });
  it("un error del saldo servidor bloquea cobros y ofrece reintento", () => {
    mocks.saldo.isError = true;
    const { result } = renderHook(() => useFacturaDetalleController("f1"));
    expect(result.current.saldoError).toBe(true);
    expect(result.current.flags.puedeRegistrarPago).toBe(false);
  });
  it("Cobrado sólo suma pagos vigentes, independientemente de las NC", () => {
    mocks.pagos = [{ monto_aplicado_factura: 20, estado_rep: "NoAplica" }, { monto_aplicado_factura: 10, estado_rep: "Cancelado" }];
    mocks.saldo.data = 38;
    const { result } = renderHook(() => useFacturaDetalleController("f1"));
    expect(result.current.saldo).toBe(38);
    expect(result.current.totalPagado).toBe(20);
  });
});
