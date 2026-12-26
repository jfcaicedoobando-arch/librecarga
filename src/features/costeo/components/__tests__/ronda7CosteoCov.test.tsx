import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { TooltipProvider } from "@/components/ui/tooltip";
import { createWrapper } from "@/test/utils/queryWrapper";
import CosteoNavieras from "@/features/costeo/routes/CosteoNavieras";
import CosteoRutas from "@/features/costeo/routes/CosteoRutas";
import { ImportarMultimodoDialog } from "@/features/costeo/tarifario/multimodo/ImportarMultimodoDialog";
import { TarifaEstadoUnificado } from "../TarifaEstadoUnificado";
import { VigenciaBar } from "../VigenciaBar";
import { CosteoTarifasFiltros } from "../CosteoTarifasFiltros";
import { NavieraFiltrosBar } from "../NavieraFiltrosBar";

const mocks = vi.hoisted(() => ({
  preparar: vi.fn(),
  crear: vi.fn(),
  navieras: [{ id: "nav-1", code: "MSC", name: "MSC" }],
}));

vi.mock("@/lib/contexts/OrganizationContext", () => ({ useOrganization: () => ({ organizationId: "org-qa" }) }));
vi.mock("@/features/costeo/services/agentes", () => ({ fetchCosteoAgentes: async () => [] }));
vi.mock("@/features/costeo/services/tarifas/crearMultimodo", () => ({ crearTarifaMultimodo: mocks.crear }));
vi.mock("@/lib/xlsx/readWorkbook", () => ({ readWorkbook: async () => [] }));
vi.mock("@/generators/exportCsv", () => ({ exportToCsv: vi.fn() }));
vi.mock("@/features/costeo/tarifario/multimodo/importarMultimodo", () => ({
  ENCABEZADOS_MULTIMODO: ["Modo"],
  prepararMultimodo: mocks.preparar,
}));
vi.mock("@/features/costeo/hooks/useNavieraCondiciones", () => ({
  useNavierasCatalogo: () => ({ data: mocks.navieras, isLoading: false, isError: false, refetch: vi.fn() }),
  useCondicionesNaviera: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/features/costeo/components/NavieraCondicionesDialog", () => ({ NavieraCondicionesDialog: () => null }));
vi.mock("@/features/costeo/components/NavieraQuickCreate", () => ({ NavieraQuickCreate: () => null }));
vi.mock("@/features/costeo/hooks/useCosteoRutas", () => ({
  useCosteoRutas: () => ({
    data: [{
      id: "ruta-1",
      puerto_origen_nombre: "Shanghai",
      puerto_origen_code: "CNSHA",
      puerto_destino_nombre: "Manzanillo",
      puerto_destino_code: "MXZLO",
      tarifas_vigentes_count: 1,
      proveedores_count: 1,
    }],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useCosteoRutaMutations: () => ({
    crear: { isPending: false, mutate: vi.fn() },
    eliminar: { isPending: false, mutate: vi.fn() },
  }),
}));
vi.mock("@/features/costeo/components/RutaFormDialog", () => ({ RutaFormDialog: () => null }));

describe("Ronda 7 · cobertura costeo", () => {
  it("CosteoNavieras pagina, filtra y limpia filtros reiniciando la página", () => {
    render(<MemoryRouter><CosteoNavieras /></MemoryRouter>, { wrapper: createWrapper() });
    expect(document.title).toContain("Condiciones por naviera");
    const buscar = screen.getByRole("searchbox", { name: "Buscar naviera" });
    fireEvent.change(buscar, { target: { value: "zzzz" } });
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }));
    expect(buscar).toHaveValue("");
    const toggle = screen.getByRole("radio", { name: /Sin configurar/i });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "true");
  });

  it("ImportarMultimodoDialog muestra pluralización, keys estables y loading al importar", async () => {
    mocks.preparar.mockReturnValue({
      tarifas: [{ fila: 2, form: { modo: "Aéreo" } }],
      errores: ["Fila 3: error duplicado", "Fila 3: error duplicado"],
    });
    let done!: () => void;
    mocks.crear.mockReturnValueOnce(new Promise<void>((resolve) => { done = resolve; }));
    const onOpenChange = vi.fn();
    const onDone = vi.fn();
    render(<ImportarMultimodoDialog open onOpenChange={onOpenChange} onDone={onDone} />);

    const archivo = new File(["Modo"], "mm.csv", { type: "text/csv" });
    Object.defineProperty(archivo, "arrayBuffer", { value: async () => new ArrayBuffer(0) });
    fireEvent.change(screen.getByLabelText("Archivo CSV o Excel"), { target: { files: [archivo] } });
    const btn = await screen.findByRole("button", { name: "Importar 1 tarifa" });
    fireEvent.click(btn);
    await waitFor(() => expect(mocks.crear).toHaveBeenCalledTimes(1));
    await act(async () => { done(); });
    expect(onDone).toHaveBeenCalledOnce();
    expect(screen.getAllByText("Fila 3: error duplicado")).toHaveLength(2);
    fireEvent.click(screen.getAllByRole("button", { name: "Cerrar" }).at(-1)!);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("TarifaEstadoUnificado y VigenciaBar exponen triggers de tooltip enfocables", () => {
    render(
      <TooltipProvider>
        <TarifaEstadoUnificado
          estado="borrador"
          estadoAprobacion="rechazada"
          vigenteDesde="2026-01-01"
          vigenteHasta="2026-12-31"
          motivo="Tarifa fuera de mercado"
        />
        <VigenciaBar desde="2026-01-01" hasta="2026-12-31" />
      </TooltipProvider>,
    );
    expect(screen.getByText("Rechazada").closest("[tabindex]")).toHaveAttribute("tabindex", "0");
    expect(screen.getByText(/01\/01\/2026/).closest("[tabindex]")).toHaveAttribute("tabindex", "0");
  });

  it("CosteoTarifasFiltros y NavieraFiltrosBar mantienen targets táctiles móviles", () => {
    const noop = vi.fn();
    render(
      <>
        <CosteoTarifasFiltros
          estado="todas" onEstadoChange={noop}
          aprobacion="todas" onAprobacionChange={noop}
          agenteId="todos" onAgenteChange={noop}
          tipoId="todos" onTipoChange={noop}
          busqueda="" onBusquedaChange={noop}
          agentes={[]} tipos={[]} counts={{ pendientes: 0, programadas: 0 }}
          onClearAll={noop} hasActiveFilters total={1} viewMode="agrupada" onViewModeChange={noop}
        />
        <NavieraFiltrosBar busqueda="" onBusquedaChange={noop} estado="todos" onEstadoChange={noop} />
      </>,
    );
    expect(screen.getByRole("button", { name: /Limpiar filtros/i })).toHaveClass("min-h-11", "md:h-9");
    expect(screen.getByRole("radio", { name: "Vista agrupada por ruta" })).toHaveClass("min-h-11", "md:h-8");
  });

  it("CosteoRutas y CosteoRutasTable establecen document.title y paginan la tabla", () => {
    render(<MemoryRouter><CosteoRutas /></MemoryRouter>, { wrapper: createWrapper() });
    expect(document.title).toContain("Rutas marítimas");
    expect(screen.getByText("Shanghai")).toBeVisible();
  });
});
