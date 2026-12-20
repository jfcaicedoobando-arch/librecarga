import type { ReactNode } from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const countActividadesVencidas = vi.hoisted(() => vi.fn().mockResolvedValue(3));
vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u-1", email: "a@b.com" } }),
}));
vi.mock("@/features/crm/services/actividades", () => ({
  countActividadesVencidas,
  listActividadesVencidas: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/features/crm/services/dashboard", () => ({
  fetchCrmDashboard: vi.fn(),
}));

import { useActividadesVencidasCount } from "../useCrmDashboard";

function makeWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  countActividadesVencidas.mockClear();
});

describe("RBAC-M7 useActividadesVencidasCount", () => {
  it("no consulta cuando enabled=false", () => {
    renderHook(() => useActividadesVencidasCount({ enabled: false }), { wrapper: makeWrapper() });
    expect(countActividadesVencidas).not.toHaveBeenCalled();
  });

  it("consulta cuando enabled=true", async () => {
    const { result } = renderHook(() => useActividadesVencidasCount({ enabled: true }), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.data).toBe(3));
    expect(countActividadesVencidas).toHaveBeenCalledWith("u-1", "a@b.com");
  });
});
