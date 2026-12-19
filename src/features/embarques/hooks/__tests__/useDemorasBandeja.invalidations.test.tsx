import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { embarques } from "../../queryKeys";

const mocks = vi.hoisted(() => ({ decidir: vi.fn(), listar: vi.fn(), avance: vi.fn(), ok: vi.fn(), err: vi.fn() }));
vi.mock("@/hooks/shared/useOrgFilter", () => ({ useOrgFilter: () => ({ organizationId: "org-1", orgListo: true }) }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: mocks.ok, notifyError: mocks.err }));
vi.mock("../../services/demorasBandeja", () => ({ fetchDemorasBandeja: mocks.listar, fetchAvanceDemoras: mocks.avance }));
vi.mock("../../services/demorasAutorizacion", () => ({ decidirDemora: mocks.decidir }));

import { useDemorasBandeja } from "../useDemorasBandeja";

describe("useDemorasBandeja invalidaciones", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listar.mockResolvedValue([]);
    mocks.avance.mockResolvedValue({ pendiente: 0, autorizada: 0, rechazada: 0, total: 0, porcentaje: 0 });
    mocks.decidir.mockResolvedValue(undefined);
  });

  it("invalida embarques.all, singleRoot, conceptosCosto y conceptosVenta al decidir", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const spy = vi.spyOn(client, "invalidateQueries");
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useDemorasBandeja("pendiente"), { wrapper });
    await act(async () => {
      await result.current.mutation.mutateAsync({
        tipo: "costo", id: "d1", decision: "autorizar", monto: 100, moneda: "USD", revision: "2026-12-01",
      });
    });
    expect(spy).toHaveBeenCalledWith({ queryKey: embarques.all });
    expect(spy).toHaveBeenCalledWith({ queryKey: embarques.singleRoot });
    expect(spy).toHaveBeenCalledWith({ queryKey: embarques.conceptosCosto() });
    expect(spy).toHaveBeenCalledWith({ queryKey: embarques.conceptosVenta() });
    client.clear();
  });
});
