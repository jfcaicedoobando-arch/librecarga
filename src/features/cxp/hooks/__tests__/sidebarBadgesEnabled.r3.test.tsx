/** @vitest-environment jsdom */
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const fetchPendientes = vi.fn().mockResolvedValue(3);
const fetchEntrantes = vi.fn().mockResolvedValue(5);
const subscribe = vi.fn().mockReturnValue(() => {});

vi.mock("@/features/cxp/services", () => ({
  fetchPendientesAprobacionCount: () => fetchPendientes(),
}));
vi.mock("@/features/cxp/services/facturasEntrantesCount", () => ({
  fetchEntrantesPorCapturarCount: () => fetchEntrantes(),
}));
vi.mock("@/features/cxp/services/facturasEntrantesRealtime", () => ({
  subscribeEntrantesBuzon: (...a: unknown[]) => subscribe(...a),
}));
vi.mock("@/hooks/shared/useOrgActiva", () => ({
  useOrgActiva: () => ({ organizationId: "org-1" }),
}));

import { useCxpPendientesAprobacion } from "../useCxpPendientesAprobacion";
import { useEntrantesPorCapturarCount } from "../useEntrantesPorCapturarCount";

function wrapper(qc: QueryClient) {
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

beforeEach(() => vi.clearAllMocks());

describe("CxP sidebar badge hooks { enabled } (#88)", () => {
  it("no consulta ni se suscribe a realtime cuando enabled=false", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderHook(
      () => ({
        pend: useCxpPendientesAprobacion({ enabled: false }),
        ent: useEntrantesPorCapturarCount({ enabled: false }),
      }),
      { wrapper: wrapper(qc) },
    );
    expect(fetchPendientes).not.toHaveBeenCalled();
    expect(fetchEntrantes).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
    qc.clear();
  });

  it("permite suscribirse cuando enabled=true (default)", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      renderHook(
        () => ({
          pend: useCxpPendientesAprobacion(),
          ent: useEntrantesPorCapturarCount(),
        }),
        { wrapper: wrapper(qc) },
      );
    });
    expect(fetchPendientes).toHaveBeenCalledTimes(1);
    expect(fetchEntrantes).toHaveBeenCalledTimes(1);
    expect(subscribe).toHaveBeenCalledTimes(1);
    qc.clear();
  });
});
