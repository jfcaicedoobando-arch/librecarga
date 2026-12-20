import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const svc = vi.hoisted(() => ({ listIdempotencyLog: vi.fn() }));
vi.mock("@/features/admin/services", () => svc);

import { IDEMPOTENCIA_PAGE_SIZE, useIdempotenciaLog } from "../useIdempotenciaLog";

function makeWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  svc.listIdempotencyLog.mockResolvedValue(
    Array.from({ length: IDEMPOTENCIA_PAGE_SIZE }, (_, i) => ({
      key: `k-${i}`,
      fn: "crear_embarque_completo",
      hits: 0,
      pending: false,
      created_at: "2026-01-01T00:00:00Z",
      user_id: "u1",
      user_email: "a@b.com",
      has_response: true,
    })),
  );
});

describe("RBAC-M8 useIdempotenciaLog paginación servidor", () => {
  it("pasa limit y offset y reinicia a página 0 al cambiar filtro", async () => {
    const { result } = renderHook(() => useIdempotenciaLog(true), { wrapper: makeWrapper() });
    await waitFor(() => expect(svc.listIdempotencyLog).toHaveBeenCalledWith(IDEMPOTENCIA_PAGE_SIZE, 0));
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));

    act(() => result.current.setPage(2));
    await waitFor(() =>
      expect(svc.listIdempotencyLog).toHaveBeenCalledWith(IDEMPOTENCIA_PAGE_SIZE, 2 * IDEMPOTENCIA_PAGE_SIZE),
    );

    act(() => result.current.setFiltroFn("consolidar_proformas"));
    expect(result.current.page).toBe(0);
  });
});
