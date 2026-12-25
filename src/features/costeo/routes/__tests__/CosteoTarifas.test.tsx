import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import CosteoTarifas from "../CosteoTarifas";

const dialogsSpy = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/shared")>()),
  useDocumentTitle: vi.fn(),
  usePermissions: () => ({ role: "admin" }),
}));

vi.mock("@/features/costeo/components/CosteoTarifasFiltros", () => ({
  CosteoTarifasFiltros: () => null,
}));
vi.mock("@/features/costeo/components/TarifasKpis", () => ({
  TarifasKpis: () => null,
}));
vi.mock("@/features/costeo/components/TarifasFilterChips", () => ({
  TarifasFilterChips: () => null,
}));
vi.mock("@/features/crm", () => ({
  BandejaPricingPanel: () => null,
  CostoVsRealPanel: () => null,
}));
vi.mock("../_sections/CosteoTarifasResultados", () => ({
  CosteoTarifasResultados: () => null,
}));
vi.mock("../_sections/CosteoTarifasDialogs", () => ({
  CosteoTarifasDialogs: (props: { multimodo: boolean; importarMm: boolean }) => {
    dialogsSpy(props);
    return (
      <output data-testid="dialogs-state">
        {`multimodo=${String(props.multimodo)};importar=${String(props.importarMm)}`}
      </output>
    );
  },
}));
vi.mock("../_sections/useFiltrosCatalogoCosteo", () => ({
  useFiltrosCatalogoCosteo: () => ({
    agentes: [],
    tipos: [],
    rutaLabel: "",
    catalogosConError: false,
    retryingCatalogos: false,
    reintentarCatalogos: vi.fn(),
  }),
}));
vi.mock("../useCosteoTarifasPageState", () => ({
  DEFAULT_ESTADO: "todas",
  useCosteoTarifasPageState: () => ({
    rutaIdFromUrl: undefined,
    clearRutaUrl: vi.fn(),
    tarifas: [],
    tarifasFiltradas: [],
    isLoading: false,
    isFetching: false,
    estado: "todas",
    setEstado: vi.fn(),
    aprobacion: "todas",
    setAprobacion: vi.fn(),
    agenteId: "todos",
    setAgenteId: vi.fn(),
    tipoId: "todos",
    setTipoId: vi.fn(),
    busqueda: "",
    setBusqueda: vi.fn(),
    soloPorVencer: false,
    setSoloPorVencer: vi.fn(),
    hasActiveFilters: false,
    clearAll: vi.fn(),
    activeKpi: null,
    onFilterPendientes: vi.fn(),
    onFilterPorVencer: vi.fn(),
    viewMode: "tabla",
    changeView: vi.fn(),
    pendientesCount: 0,
    programadasCount: 0,
    nuevo: vi.fn(),
  }),
}));

describe("CosteoTarifas", () => {
  it("abre los diálogos de importar y nueva tarifa aérea/terrestre", () => {
    dialogsSpy.mockClear();
    render(
      <MemoryRouter>
        <CosteoTarifas />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("dialogs-state")).toHaveTextContent("multimodo=false;importar=false");

    fireEvent.click(screen.getByRole("button", { name: "Importar aéreas/terrestres" }));
    expect(screen.getByTestId("dialogs-state")).toHaveTextContent("multimodo=false;importar=true");

    fireEvent.click(screen.getByRole("button", { name: "Nueva aérea/terrestre" }));
    expect(screen.getByTestId("dialogs-state")).toHaveTextContent("multimodo=true;importar=true");
  });
});
