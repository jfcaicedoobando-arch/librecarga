import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const setPage = vi.fn();

vi.mock("@/hooks/shared", () => ({
  usePermissions: () => ({ isAdmin: true }),
  useDocumentTitle: vi.fn(),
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
    totales: { total: 60, reintentos: 0, pendientes: 0 },
  }),
}));

import Idempotencia from "../Idempotencia";

describe("Idempotencia pagination (RBAC/Admin)", () => {
  it("ejecuta los updaters de Anterior y Siguiente sobre la página actual", () => {
    render(<Idempotencia />);
    fireEvent.click(screen.getByRole("button", { name: "Anterior" }));
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    expect(setPage).toHaveBeenCalledTimes(2);
    const prevUpdater = setPage.mock.calls[0][0] as (p: number) => number;
    const nextUpdater = setPage.mock.calls[1][0] as (p: number) => number;
    expect(prevUpdater(1)).toBe(0);
    expect(prevUpdater(0)).toBe(0);
    expect(nextUpdater(1)).toBe(2);
  });
});
