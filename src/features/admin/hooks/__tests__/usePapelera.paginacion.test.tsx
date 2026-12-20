import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const svc = vi.hoisted(() => ({
  listTrash: vi.fn(),
  listTrashCounts: vi.fn(),
  restoreRecord: vi.fn(),
  purgeRecord: vi.fn(),
}));
vi.mock("@/features/admin/services", () => svc);
vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: vi.fn(), notifySuccess: vi.fn() }));

import { PAPELERA_PAGE_SIZE, usePapelera } from "../usePapelera";

function makeWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  svc.listTrash.mockResolvedValue(
    Array.from({ length: PAPELERA_PAGE_SIZE }, (_, i) => ({ id: `r-${i}`, label: `R-${i}` })),
  );
  svc.listTrashCounts.mockResolvedValue([{ tabla: "embarques", total: 120 }]);
});

describe("RBAC-M8 usePapelera paginación servidor", () => {
  it("pasa limit y offset según la página y reinicia a 0 al cambiar tabla", async () => {
    const { result } = renderHook(() => usePapelera(true), { wrapper: makeWrapper() });
    await waitFor(() => expect(svc.listTrash).toHaveBeenCalledWith("embarques", PAPELERA_PAGE_SIZE, 0));
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));

    act(() => result.current.setPage(1));
    await waitFor(() =>
      expect(svc.listTrash).toHaveBeenCalledWith("embarques", PAPELERA_PAGE_SIZE, PAPELERA_PAGE_SIZE),
    );

    act(() => result.current.setTabla("clientes"));
    expect(result.current.page).toBe(0);
    await waitFor(() => expect(svc.listTrash).toHaveBeenCalledWith("clientes", PAPELERA_PAGE_SIZE, 0));
  });
});
