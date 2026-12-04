import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import Tesoreria from "../Tesoreria";

vi.mock("@/features/tesoreria/hooks", () => ({
  useResumenTesoreria: () => ({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() }),
  useMovimientosPendientes: () => ({ data: 0 }),
}));
vi.mock("@/features/catalogos/hooks", () => ({
  useExchangeRates: () => ({ data: { esFallback: false } }),
}));
vi.mock("@/hooks/shared/usePdfExport", () => ({
  usePdfExport: () => ({ isExporting: false, run: vi.fn() }),
}));

describe("Tesoreria título de documento", () => {
  it("actualiza document.title con Tesorería al montar la ruta", () => {
    document.title = "Anterior";
    render(
      <MemoryRouter>
        <Tesoreria />
      </MemoryRouter>,
    );
    expect(document.title).toContain("Tesorería");
  });
});
