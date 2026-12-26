import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Clientes from "../Clientes";

const h = vi.hoisted(() => ({
  mobile: false,
  data: [] as Array<Record<string, unknown>>,
  count: 0,
  search: "",
  setSearch: vi.fn(),
  setPage: vi.fn(),
  setPageSize: vi.fn(),
}));

vi.mock("@/features/cliente/hooks", () => ({
  useClientesPaginados: () => ({ data: { data: h.data, count: h.count }, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/hooks/shared", () => ({
  usePermissions: () => ({ canAltaCliente: true }),
  useDebounce: (v: string) => v,
  useOrgFilter: () => ({ organizationId: "org-1" }),
  useDocumentTitle: vi.fn(),
  useCargaExpirada: () => false,
  useIsMobile: () => h.mobile,
}));
vi.mock("@/hooks/shared/useIsMobile", () => ({ useIsMobile: () => h.mobile }));
vi.mock("@/hooks/shared/useTableFilters", () => ({
  useTableFilters: () => ({
    search: h.search, setSearch: h.setSearch, page: 0, setPage: h.setPage,
    pageSize: 50, setPageSize: h.setPageSize, activeChips: [], activeCount: 0, resetAll: vi.fn(),
  }),
}));
vi.mock("@/features/auditoria", () => ({ useRegistrarActividad: () => ({ mutate: vi.fn() }) }));
vi.mock("@/features/cliente/components/NuevoClienteDialog", () => ({ default: ({ open }: { open: boolean }) => (open ? <div>Modal nuevo cliente</div> : null) }));
vi.mock("@/components/shared/BulkImportDialog", () => ({ BulkImportDialog: () => null }));
vi.mock("@/features/cliente/components/ClienteMobileCard", () => ({ ClienteMobileCard: ({ c }: { c: { nombre: string } }) => <div>Móvil: {c.nombre}</div> }));

function renderClientes() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter><QueryClientProvider client={qc}><Clientes /></QueryClientProvider></MemoryRouter>,
  );
}

beforeEach(() => {
  h.mobile = false; h.data = []; h.count = 0; h.search = "";
  h.setSearch.mockClear(); h.setPage.mockClear(); h.setPageSize.mockClear();
});

describe("Clientes · cobertura de acciones vacías, filas y móvil", () => {
  it("muestra EmptyState con Limpiar búsqueda y Crear cliente", () => {
    h.search = "acme";
    const { unmount } = renderClientes();
    fireEvent.click(screen.getAllByRole("button", { name: "Limpiar búsqueda" })[1]);
    expect(h.setSearch).toHaveBeenCalledWith("");
    unmount();

    h.search = "";
    renderClientes();
    fireEvent.click(screen.getAllByRole("button", { name: "Crear cliente" })[1]);
    expect(screen.getByText("Modal nuevo cliente")).toBeVisible();
  });

  it("renderiza fila desktop, tarjeta móvil y cambia pageSize", () => {
    h.data = [{ id: "c-1", nombre: "Acme Corp", rfc: "ACM010101AAA", email: "a@acme.mx", activo: true }];
    h.count = 60;
    const { rerender } = renderClientes();
    expect(screen.getByText("Acme Corp")).toBeVisible();
    const sizeSelect = screen.getByRole("combobox", { name: "Registros por página" });
    fireEvent.keyDown(sizeSelect, { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: "100 / pág" }));
    expect(h.setPageSize).toHaveBeenCalledWith(100);
    expect(h.setPage).toHaveBeenCalledWith(0);

    h.mobile = true;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    rerender(<MemoryRouter><QueryClientProvider client={qc}><Clientes /></QueryClientProvider></MemoryRouter>);
    expect(screen.getByText("Móvil: Acme Corp")).toBeVisible();
    expect(screen.getByRole("link")).toHaveAttribute("href", "/clientes/c-1");
  });
});
