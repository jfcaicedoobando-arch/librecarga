import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import Clientes from "../Clientes";

const cliente = vi.hoisted(() => ({ id: "c1", nombre: "Cliente de prueba" }));
vi.mock("@/features/cliente/hooks", () => ({
  useClientesPaginados: () => ({ data: { data: [cliente], count: 115 }, isLoading: false, isError: false }),
}));
vi.mock("@/hooks/shared", () => ({
  usePermissions: () => ({ canAltaCliente: false }), useOrgFilter: () => ({ organizationId: "org" }),
  useCargaExpirada: () => false, useDocumentTitle: vi.fn(), useDebounce: (v: string) => v,
}));
vi.mock("@/hooks/shared/useTableFilters", () => ({
  useTableFilters: () => ({ page: 0, pageSize: 50, search: "", activeCount: 0, activeChips: [] }),
}));
vi.mock("@/features/auditoria", () => ({ useRegistrarActividad: () => ({ mutate: vi.fn() }) }));
vi.mock("@/features/cliente/components/NuevoClienteDialog", () => ({ default: () => null }));
vi.mock("@/features/cliente/components/clientesTableConfig", () => ({ buildClientesColumns: () => [] }));
vi.mock("@/components/shared/BulkImportDialog", () => ({ BulkImportDialog: () => null }));
vi.mock("@/components/shared/filters/UnifiedFiltersBar", () => ({ UnifiedFiltersBar: () => null }));
vi.mock("@/components/shared/PageHeader", () => ({ PageHeader: () => null }));
vi.mock("@/components/shared/dataTable/ResponsiveDataTable", () => ({
  ResponsiveDataTable: ({ data, getRowHref, pagination }: {
    data: (typeof cliente)[];
    getRowHref: (c: typeof cliente) => string;
    pagination: { totalPages: number };
  }) => <a href={getRowHref(data[0])}>{data[0].nombre} · {pagination.totalPages} páginas</a>,
}));

it("conserva el ID para abrir el expediente y calcula las páginas con el total del servidor", () => {
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><Clientes /></QueryClientProvider></MemoryRouter>);
  expect(screen.getByRole("link", { name: "Cliente de prueba · 3 páginas" })).toHaveAttribute("href", "/clientes/c1");
  expect(screen.queryByRole("button", { name: "Crear cliente" })).not.toBeInTheDocument();
});
