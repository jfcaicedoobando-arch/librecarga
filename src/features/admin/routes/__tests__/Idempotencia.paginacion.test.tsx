import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

const setPage = vi.fn();

vi.mock("@/hooks/shared", () => ({
  usePermissions: () => ({ isAdmin: true }),
  useDocumentTitle: vi.fn(),
  useIsMobile: () => false,
}));

vi.mock("@/features/admin/hooks", () => ({
  useIdempotenciaLog: () => ({
    filtroFn: "todos",
    setFiltroFn: vi.fn(),
    page: 1,
    setPage,
    hasNextPage: true,
    rows: [],
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
    totales: { totalCreados: 40, totalCacheados: 15, totalDuplicadosBloqueados: 5 },
  }),
}));

import Idempotencia from "../Idempotencia";

describe("Idempotencia pagination (RBAC/Admin)", () => {
  it("ejecuta Anterior y Siguiente sobre la página actual con PaginationControls", () => {
    render(<MemoryRouter><Idempotencia /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Anterior" }));
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    expect(setPage).toHaveBeenCalledTimes(2);
    expect(setPage).toHaveBeenNthCalledWith(1, 0);
    expect(setPage).toHaveBeenNthCalledWith(2, 2);
  });
});
