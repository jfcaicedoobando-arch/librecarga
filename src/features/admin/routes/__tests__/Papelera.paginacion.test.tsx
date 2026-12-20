import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const setPage = vi.fn();
const usePapeleraMock = vi.fn();

vi.mock("@/hooks/shared", () => ({
  usePermissions: () => ({ isAdmin: true }),
  useDocumentTitle: vi.fn(),
}));

vi.mock("@/features/admin/hooks", () => ({
  usePapelera: () => usePapeleraMock(),
}));

import Papelera from "../Papelera";

function baseState(overrides: Record<string, unknown> = {}) {
  return {
    tabla: "embarques",
    setTabla: vi.fn(),
    page: 0,
    setPage,
    pageSize: 50,
    hasNextPage: false,
    rows: [],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    counts: [],
    restore: { mutate: vi.fn(), isPending: false },
    purge: { mutateAsync: vi.fn(), isPending: false },
    countsLoading: false,
    countsError: false,
    countsFetching: false,
    refetchCounts: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Papelera pagination (RBAC/Admin)", () => {
  it("oculta los controles de paginación en página 0 sin siguiente", () => {
    usePapeleraMock.mockReturnValue(baseState());
    render(<Papelera />);
    expect(screen.queryByRole("button", { name: "Anterior" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Siguiente" })).not.toBeInTheDocument();
  });

  it("muestra total de tabla y pagina con Anterior y Siguiente", () => {
    usePapeleraMock.mockReturnValue(
      baseState({
        page: 1,
        hasNextPage: true,
        counts: [{ tabla: "embarques", total: 120 }],
      }),
    );
    render(<Papelera />);
    expect(screen.getByText(/120 registros en esta tabla/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Anterior" }));
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    expect(setPage).toHaveBeenCalledTimes(2);
    const prevUpdater = setPage.mock.calls[0][0] as (p: number) => number;
    const nextUpdater = setPage.mock.calls[1][0] as (p: number) => number;
    expect(prevUpdater(1)).toBe(0);
    expect(nextUpdater(1)).toBe(2);
  });
});
