import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { useEmbarqueSubmitOrchestrator } from "../useEmbarqueSubmitOrchestrator";
import { MemoryRouter } from "react-router";

const { createEmbarqueMock, resolverExpedienteMock, subirDocsMock, updateEstadoMock } = vi.hoisted(() => ({
  createEmbarqueMock: vi.fn().mockResolvedValue({ id: "1" }),
  resolverExpedienteMock: vi.fn().mockResolvedValue("EXP-001"),
  subirDocsMock: vi.fn().mockResolvedValue([]),
  updateEstadoMock: vi.fn(),
}));

vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { email: "test@example.com" } }),
}));

vi.mock("@/features/embarques/hooks/useEmbarques", () => ({
  useCreateEmbarque: () => ({ mutateAsync: createEmbarqueMock, isPending: false }),
}));

vi.mock("@/features/cotizacion/hooks", () => ({
  useUpdateEstadoCotizacion: () => ({ mutateAsync: updateEstadoMock }),
}));

vi.mock("@/hooks/shared", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));
vi.mock("@/features/auditoria", () => ({ useRegistrarActividad: () => ({ mutate: vi.fn() }) }));

vi.mock("@/features/embarques/services", () => ({
  resolverExpediente: resolverExpedienteMock,
  subirDocumentosEmbarque: subirDocsMock,
}));

const makeWrapper = (client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })) => {
  return ({ children }: { children: React.ReactNode }) => (
    <MemoryRouter>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </MemoryRouter>
  );
};

type SubmitParams = Parameters<ReturnType<typeof useEmbarqueSubmitOrchestrator>["submit"]>[0];

function makeSubmitParams(overrides: Partial<SubmitParams> = {}): SubmitParams {
  const base = {
    values: { modo: "Marítimo", tipo: "FCL", blMaster: "BL123" },
    modoExpediente: "nuevo",
    expedienteSeleccionado: null,
    cotizacionVinculada: null,
    contactos: [],
    selectedClienteNombre: "Cliente Test",
    proveedoresDb: [],
    documentosArchivos: {},
    buildEmbarquePayload: vi.fn().mockReturnValue({}),
    buildConceptosVentaPayload: vi.fn().mockReturnValue([]),
    buildConceptosCostoPayload: vi.fn().mockReturnValue([]),
    getDocumentosChecklist: vi.fn().mockReturnValue([]),
    conceptosVenta: [],
    conceptosCosto: [],
    ...overrides,
  };
  // SAFE-CAST: el tipo `SubmitParams` es interno del hook y mezcla fixtures complejos
  // (RHF values, queries) que sólo importan parcialmente para estos tests.
  return base as unknown as SubmitParams;
}

describe("useEmbarqueSubmitOrchestrator", () => {
  it("inicializa correctamente", () => {
    const { result } = renderHook(() => useEmbarqueSubmitOrchestrator(), { wrapper: makeWrapper() });
    expect(result.current.submit).toBeDefined();
    expect(result.current.isPending).toBe(false);
  });

  it("el flujo de submit llama a las dependencias con argumentos correctos", async () => {
    const { result } = renderHook(() => useEmbarqueSubmitOrchestrator(), { wrapper: makeWrapper() });
    resolverExpedienteMock.mockClear();
    subirDocsMock.mockClear();
    createEmbarqueMock.mockClear();

    let success = false;
    await act(async () => {
      success = await result.current.submit(makeSubmitParams());
    });
    expect(resolverExpedienteMock).not.toHaveBeenCalled();
    expect(createEmbarqueMock).toHaveBeenCalledWith(expect.objectContaining({
      embarque: expect.objectContaining({ estado: "Borrador", expediente: null }),
    }));
    expect(subirDocsMock).toHaveBeenCalledTimes(1);
    expect(createEmbarqueMock).toHaveBeenCalledTimes(1);
    expect(success).toBe(true);
  });

  it("retorna false y no crea embarque si falta el expediente existente seleccionado", async () => {
    createEmbarqueMock.mockClear();
    const { result } = renderHook(() => useEmbarqueSubmitOrchestrator(), { wrapper: makeWrapper() });
    let success = true;
    await act(async () => {
      success = await result.current.submit(makeSubmitParams({ modoExpediente: "existente" }));
    });
    expect(success).toBe(false);
    expect(createEmbarqueMock).not.toHaveBeenCalled();
  });

  it("retorna false cuando subirDocumentos falla", async () => {
    subirDocsMock.mockRejectedValueOnce(new Error("upload error"));
    createEmbarqueMock.mockClear();
    const { result } = renderHook(() => useEmbarqueSubmitOrchestrator(), { wrapper: makeWrapper() });
    let success = true;
    await act(async () => {
      success = await result.current.submit(makeSubmitParams());
    });
    expect(success).toBe(false);
    expect(createEmbarqueMock).not.toHaveBeenCalled();
  });

  it("modo existente: usa expedienteSeleccionado sin invocar resolverExpediente", async () => {
    resolverExpedienteMock.mockClear();
    createEmbarqueMock.mockClear();
    const { result } = renderHook(() => useEmbarqueSubmitOrchestrator(), { wrapper: makeWrapper() });
    // SAFE-CAST: ExpedienteCliente es opaco; aquí basta con un fixture mínimo.
    const expedienteFixture = { expediente: "EXP-999", cliente_id: "cli-1" } as unknown as SubmitParams["expedienteSeleccionado"];
    let success = false;
    await act(async () => {
      success = await result.current.submit(
        makeSubmitParams({ modoExpediente: "existente", expedienteSeleccionado: expedienteFixture }),
      );
    });
    expect(resolverExpedienteMock).not.toHaveBeenCalled();
    expect(createEmbarqueMock).toHaveBeenCalledTimes(1);
    expect(success).toBe(true);
  });

  it("con cotizacionVinculada sólo invalida cotizaciones sin promover directamente a En operación", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");
    updateEstadoMock.mockClear();
    createEmbarqueMock.mockClear();
    const { result } = renderHook(() => useEmbarqueSubmitOrchestrator(), { wrapper: makeWrapper(client) });
    // SAFE-CAST: fixture mínimo de cotización vinculada para Fase 4.
    const cotizacionVinculada = { id: "cot-1", folio: "COT-001" } as unknown as SubmitParams["cotizacionVinculada"];
    let success = false;
    await act(async () => {
      success = await result.current.submit(makeSubmitParams({ cotizacionVinculada }));
    });
    expect(success).toBe(true);
    expect(updateEstadoMock).not.toHaveBeenCalled();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.cotizaciones.all });
  });

  it("OPS-H4: mutex síncrono evita doble envío simultáneo y expone isPending", async () => {
    let resolver: (v: { id: string }) => void = () => undefined;
    createEmbarqueMock.mockClear();
    createEmbarqueMock.mockReturnValueOnce(new Promise((r) => { resolver = r; }));
    const { result } = renderHook(() => useEmbarqueSubmitOrchestrator(), { wrapper: makeWrapper() });
    let r1: Promise<boolean> | undefined;
    let r2: Promise<boolean> | undefined;
    act(() => {
      r1 = result.current.submit(makeSubmitParams());
      r2 = result.current.submit(makeSubmitParams());
    });
    expect(result.current.isPending).toBe(true);
    expect(await r2).toBe(false);
    await act(async () => { resolver({ id: "emb-mutex" }); });
    expect(await r1).toBe(true);
    expect(result.current.isPending).toBe(false);
    expect(createEmbarqueMock).toHaveBeenCalledTimes(1);
  });
});
