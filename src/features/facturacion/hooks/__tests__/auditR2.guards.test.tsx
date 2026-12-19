import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { facturas as facturasKeys } from "@/features/facturacion/queryKeys";
import { queryKeys } from "@/lib/query";

const mocks = vi.hoisted(() => ({
  crearNotaCredito: vi.fn(),
  timbrarNcMutate: vi.fn(),
  cancelarReset: vi.fn(),
  cancelarMutate: vi.fn(),
  sustitutasData: [] as Array<{ id: string; estado: string; uuid_fiscal: string | null }>,
  timbrarRepsSecuencial: vi.fn(),
  invalidarTrasRep: vi.fn(),
  eliminarFacturaBorrador: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock("@/features/facturacion/services/notasCredito", () => ({
  crearNotaCredito: mocks.crearNotaCredito,
}));
vi.mock("@/features/facturacion/hooks/useNotaCreditoFacturapi", () => ({
  useTimbrarNotaCredito: () => ({ mutateAsync: mocks.timbrarNcMutate }),
}));
vi.mock("@/features/facturacion/hooks/useTimbrarFactura", () => ({
  useCancelarFactura: () => ({
    reset: mocks.cancelarReset,
    mutate: mocks.cancelarMutate,
    isPending: false,
    isError: false,
    error: null,
  }),
}));
vi.mock("@/features/facturacion/hooks/useSustitutasDeFactura", () => ({
  useSustitutasDeFactura: () => ({ data: mocks.sustitutasData, isLoading: false, isError: false }),
}));
vi.mock("@/features/facturacion/services/repLote", async (orig) => ({
  ...(await orig<typeof import("@/features/facturacion/services/repLote")>()),
  timbrarRepsSecuencial: mocks.timbrarRepsSecuencial,
}));
vi.mock("@/features/facturacion/hooks/invalidarRep", () => ({
  invalidarTrasRep: mocks.invalidarTrasRep,
}));
vi.mock("@/features/facturacion/services/eliminarBorrador", () => ({
  eliminarFacturaBorrador: mocks.eliminarFacturaBorrador,
}));
vi.mock("@/features/facturacion/services/conceptosFacturaCrud", () => ({
  agregarConceptoFactura: vi.fn(),
  actualizarConceptoFactura: vi.fn(),
  eliminarConceptoFactura: vi.fn(),
}));
vi.mock("react-router", async (orig) => ({
  ...(await orig<typeof import("react-router")>()),
  useNavigate: () => mocks.navigate,
}));
vi.mock("@/lib/ui/appFeedback", () => ({
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
  notifyWarning: vi.fn(),
}));

import { useNotaCreditoSubmit } from "../useNotaCreditoSubmit";
import { useCancelarFacturaController } from "../useCancelarFacturaController";
import { useTimbrarRepsLote } from "../useTimbrarRepsLote";
import { useRegistrarPagoInit } from "../useRegistrarPagoInit";
import { useFacturaConceptosEditorController } from "../useFacturaConceptosEditorController";
import { useEliminarBorradorFactura } from "../useEliminarBorradorFactura";

function makeWrapper(qc: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.sustitutasData = [];
});

describe("auditR2 guards · facturación", () => {
  it("queryKeys.notasCreditoRecientes() sin filtros es prefijo de las consultas filtradas", () => {
    expect(facturasKeys.notasCreditoRecientes()).toEqual(["factura_notas_credito", "recientes"]);
    expect(facturasKeys.notasCreditoRecientes({ estado: "Timbrada" })).toEqual([
      "factura_notas_credito",
      "recientes",
      { estado: "Timbrada" },
    ]);
  });

  it("useNotaCreditoSubmit bloquea doble envío síncrono y libera inFlightRef en finally", async () => {
    let resolver!: (v: unknown) => void;
    mocks.crearNotaCredito.mockReturnValue(new Promise((r) => { resolver = r; }));
    const qc = new QueryClient();
    const { result } = renderHook(
      () => useNotaCreditoSubmit({ facturaId: "f1", open: true, onOpenChange: vi.fn() }),
      { wrapper: makeWrapper(qc) },
    );
    const build = () => ({ factura_id: "f1", motivo: "Descuento" as const, descripcion: "d", monto: 10, moneda: "MXN" as const, tipo_cambio: 1, fecha_emision: "2026-10-04" });
    await act(async () => {
      const p1 = result.current.enviar(build, false);
      const p2 = result.current.enviar(build, false);
      await p2;
      resolver({ id: "nc-1" });
      await p1;
    });
    expect(mocks.crearNotaCredito).toHaveBeenCalledTimes(1);
    mocks.crearNotaCredito.mockResolvedValueOnce({ id: "nc-2" });
    await act(async () => { await result.current.enviar(build, false); });
    expect(mocks.crearNotaCredito).toHaveBeenCalledTimes(2);
    qc.clear();
  });

  it("useCancelarFacturaController resetea estado al cambiar open/facturaId y filtra sustitutas con FACTURA_ESTADOS_VIVOS", () => {
    mocks.sustitutasData = [
      { id: "s1", estado: "Emitida", uuid_fiscal: "u1" },
      { id: "s2", estado: "Pagada", uuid_fiscal: "u2" },
      { id: "s3", estado: "Parcialmente pagada", uuid_fiscal: "u3" },
      { id: "s4", estado: "Vencida", uuid_fiscal: "u4" },
      { id: "s5", estado: "Cancelada", uuid_fiscal: "u5" },
      { id: "s6", estado: "Borrador", uuid_fiscal: null },
    ];
    const { result, rerender } = renderHook(
      ({ id, open }: { id: string; open: boolean }) =>
        useCancelarFacturaController({ facturaId: id, open, onOpenChange: vi.fn() }),
      { initialProps: { id: "f1", open: true } },
    );
    expect(result.current.sustitutasTimbradas.map((s) => s.id)).toEqual(["s1", "s2", "s3", "s4"]);
    act(() => {
      result.current.setMotivo("01");
      result.current.setSustitutaId("s1");
      result.current.setConsultarOpen(true);
    });
    expect(result.current.motivo).toBe("01");
    expect(result.current.consultarOpen).toBe(true);
    mocks.cancelarReset.mockClear();
    rerender({ id: "f2", open: true });
    expect(mocks.cancelarReset).toHaveBeenCalledTimes(1);
    expect(result.current.motivo).toBe("02");
    expect(result.current.sustitutaId).toBe("");
    expect(result.current.consultarOpen).toBe(false);
  });

  it("useTimbrarRepsLote bloquea reentrada simultánea y llama invalidarTrasRep en finally", async () => {
    let resolver!: (v: unknown) => void;
    mocks.timbrarRepsSecuencial.mockReturnValue(new Promise((r) => { resolver = r; }));
    const qc = new QueryClient();
    const { result } = renderHook(() => useTimbrarRepsLote(), { wrapper: makeWrapper(qc) });
    await act(async () => {
      const p1 = result.current.timbrar(["p1"]);
      const p2 = result.current.timbrar(["p2"]);
      expect(await p2).toEqual({ ok: 0, pendientes: 0, fallos: [] });
      resolver({ ok: 1, pendientes: 0, fallos: [] });
      expect(await p1).toEqual({ ok: 1, pendientes: 0, fallos: [] });
    });
    expect(mocks.timbrarRepsSecuencial).toHaveBeenCalledTimes(1);
    expect(mocks.invalidarTrasRep).toHaveBeenCalledWith(qc);
    qc.clear();
  });

  it("useRegistrarPagoInit espera !cargando antes de inicializar con saldo", () => {
    const setValues = vi.fn();
    const { rerender } = renderHook(
      ({ cargando, saldo }: { cargando: boolean; saldo: number }) =>
        useRegistrarPagoInit(true, { id: "f1", moneda: "MXN" }, saldo, setValues, cargando),
      { initialProps: { cargando: true, saldo: 0 } },
    );
    expect(setValues).not.toHaveBeenCalled();
    rerender({ cargando: false, saldo: 250 });
    expect(setValues).toHaveBeenCalledTimes(1);
    expect(setValues.mock.calls[0][0].monto).toBe("250.00");
    rerender({ cargando: false, saldo: 999 });
    expect(setValues).toHaveBeenCalledTimes(1);
  });

  it("useFacturaConceptosEditorController resetea editingId, showNew y draft al cambiar facturaId", () => {
    const qc = new QueryClient();
    const { result, rerender } = renderHook(
      ({ facturaId }: { facturaId: string }) =>
        useFacturaConceptosEditorController({ facturaId, organizationId: "org", moneda: "MXN" }),
      { initialProps: { facturaId: "f1" }, wrapper: makeWrapper(qc) },
    );
    act(() => {
      result.current.setShowNew(true);
      result.current.setEditingId("c1");
      result.current.setDraft({ ...result.current.EMPTY, descripcion: "Borrador" });
    });
    rerender({ facturaId: "f2" });
    expect(result.current.showNew).toBe(false);
    expect(result.current.editingId).toBeNull();
    expect(result.current.draft.descripcion).toBe("");
    qc.clear();
  });

  it("useEliminarBorradorFactura invalida bandejas y auditoria de embarques", async () => {
    mocks.eliminarFacturaBorrador.mockResolvedValueOnce(undefined);
    const qc = new QueryClient();
    for (const key of [queryKeys.facturacion.bandejaPrefix(), queryKeys.bandejas.all, queryKeys.auditoria.embarques]) {
      qc.setQueryData(key, []);
    }
    const { result } = renderHook(() => useEliminarBorradorFactura(), { wrapper: makeWrapper(qc) });
    await act(async () => {
      result.current.eliminar("f1");
      await vi.waitFor(() => expect(mocks.eliminarFacturaBorrador).toHaveBeenCalledWith("f1"));
    });
    await vi.waitFor(() => {
      expect(qc.getQueryState(queryKeys.facturacion.bandejaPrefix())?.isInvalidated).toBe(true);
      expect(qc.getQueryState(queryKeys.bandejas.all)?.isInvalidated).toBe(true);
      expect(qc.getQueryState(queryKeys.auditoria.embarques)?.isInvalidated).toBe(true);
    });
    qc.clear();
  });
});
