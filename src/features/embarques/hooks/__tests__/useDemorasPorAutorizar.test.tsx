import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { useDemorasPorAutorizar } from "../useDemorasPorAutorizar";

vi.mock("@/hooks/shared/useOrgFilter", () => ({
  useOrgFilter: () => ({ organizationId: "org-1", orgListo: true }),
}));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: vi.fn(), notifyError: vi.fn() }));
vi.mock("../../services/demorasAutorizacion", () => ({
  decidirDemora: vi.fn().mockResolvedValue(undefined),
  fetchDemorasPendientes: vi.fn().mockResolvedValue({ costos: [], ventas: [] }),
}));

it("invalida la bandeja de demoras al autorizar o rechazar", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const spy = vi.spyOn(client, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useDemorasPorAutorizar("emb-1"), { wrapper });
  await act(async () => {
    await result.current.mutation.mutateAsync({
      id: "d-1", tipo: "costo", decision: "autorizar", monto: 2500, moneda: "MXN", revision: "2026-01-01",
    });
  });
  expect(spy).toHaveBeenCalledWith({ queryKey: ["embarques", "demoras-bandeja"] });
  expect(spy).toHaveBeenCalledWith({ queryKey: ["embarques", "reconciliacion", "emb-1"] });
  expect(spy).toHaveBeenCalledWith({ queryKey: ["embarques", "reconciliacion3c", "emb-1"] });
  expect(spy).toHaveBeenCalledWith({ queryKey: ["embarques", "alertas-conteos"] });
});
