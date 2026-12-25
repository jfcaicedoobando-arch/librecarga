import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import Facturacion from "../Facturacion";

vi.mock("@/hooks/shared", () => ({
  useDocumentTitle: () => {},
  usePermissions: () => ({ canEmitirFactura: true }),
}));
vi.mock("@/features/facturacion/hooks", () => ({
  useFacturacionDateRange: () => ({
    setRango: vi.fn(),
    limpiar: vi.fn(),
    desdeIso: "",
    hastaIso: "",
  }),
  useFacturacionPageController: () => ({
    search: "",
    setSearch: vi.fn(),
    filterEstado: "todos",
    filterCliente: "todos",
    setFilter: vi.fn(),
    page: 0,
    setPage: vi.fn(),
    pageSize: 20,
    setPageSize: vi.fn(),
    paginatedFacturas: [],
    facturasFiltradas: [],
    totalPages: 1,
    totalCount: 0,
    rangoInvertido: false,
    loadingFacturas: false,
    errorFacturas: false,
    refetchFacturas: vi.fn(),
    clientesDisponibles: [],
    loadingClientes: false,
    errorClientes: false,
    refetchClientes: vi.fn(),
    exportarFacturasCsv: vi.fn(),
    exportarLayoutContable: vi.fn(),
    exportando: false,
    exportacionDeshabilitada: false,
  }),
}));
vi.mock("@/features/facturacion/components/DashboardEjecutivoFacturacion", () => ({
  DashboardEjecutivoFacturacion: () => null,
}));
vi.mock("@/features/facturacion/components/PeriodoFiscalSelector", () => ({
  PeriodoFiscalSelector: () => null,
}));
vi.mock("@/features/facturacion/components/bandejas/FacturacionBandejasTabs", () => ({
  FacturacionBandejasTabs: () => <div data-testid="bandejas-tabs" />,
}));
vi.mock("@/features/facturacion/components/FacturacionDialogs", () => ({
  FacturacionDialogs: ({ openFacturaManual }: { openFacturaManual: boolean }) => (
    <div data-testid="factura-manual-open">{String(openFacturaManual)}</div>
  ),
}));
vi.mock("../facturacionColumns", () => ({ buildFacturaColumns: () => [] }));

describe("Facturacion route", () => {
  it("abre el diálogo de nueva factura manual al pulsar el botón del header", () => {
    render(
      <MemoryRouter>
        <Facturacion />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("factura-manual-open")).toHaveTextContent("false");
    fireEvent.click(screen.getByRole("button", { name: /Nueva factura manual/i }));
    expect(screen.getByTestId("factura-manual-open")).toHaveTextContent("true");
  });
});
