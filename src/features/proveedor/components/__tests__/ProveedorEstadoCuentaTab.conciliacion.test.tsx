import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { ProveedorEstadoCuentaTab } from "../ProveedorEstadoCuentaTab";

const mockUseProveedorMovimientos = vi.fn();
vi.mock("@/features/proveedor/hooks/useProveedorMovimientos", () => ({
  useProveedorMovimientos: (...args: unknown[]) => mockUseProveedorMovimientos(...args),
}));

describe("ProveedorEstadoCuentaTab rounding & reconciliation", () => {
  it("aligns 2-decimal cargos - abonos = saldo and shows reconciliation note when aging differs", () => {
    mockUseProveedorMovimientos.mockReturnValue({
      isLoading: false,
      isFetching: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
      data: {
        movimientos: [],
        saldo_apertura: [],
        aging: [{ moneda: "USD", bucket: "1-30", saldo: 200, conteo: 1 }],
        saldos: [{ moneda: "USD", cargos: 100.004, abonos: 50.006, saldo: 49.998 }],
        total_movimientos: 0,
        hay_mas: false,
      },
    });

    render(
      <MemoryRouter>
        <ProveedorEstadoCuentaTab proveedorId="p1" proveedorNombre="Prov Test" />
      </MemoryRouter>,
    );

    // 100.00 - 50.01 = 49.99 (no 1-cent mismatch)
    expect(screen.getByText(/cargos .*100\.00 .* abonos .*50\.01/i)).toBeInTheDocument();
    expect(screen.getByText(/49\.99/)).toBeInTheDocument();
    // Differs from aging (200.00) -> reconciliation note shown
    expect(screen.getByText(/anticipos sin aplicar o tolerancias de facturas marcadas como Pagada/i)).toBeInTheDocument();
  });

  it("shows matching note when saldos equal aging", () => {
    mockUseProveedorMovimientos.mockReturnValue({
      isLoading: false,
      isFetching: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
      data: {
        movimientos: [],
        saldo_apertura: [],
        aging: [{ moneda: "MXN", bucket: "1-30", saldo: 100, conteo: 1 }],
        saldos: [{ moneda: "MXN", cargos: 100, abonos: 0, saldo: 100 }],
        total_movimientos: 0,
        hay_mas: false,
      },
    });

    render(
      <MemoryRouter>
        <ProveedorEstadoCuentaTab proveedorId="p1" proveedorNombre="Prov Test" />
      </MemoryRouter>,
    );

    expect(screen.getByText(/cuadra contra la antigüedad de saldos/i)).toBeInTheDocument();
  });
});
