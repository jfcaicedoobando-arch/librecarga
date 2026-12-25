import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { withNuqsTestingAdapter } from "nuqs/adapters/testing";
import { MemoryRouter } from "react-router";
import type { ReactNode } from "react";
import CxcAging from "../CxcAging";
import CxpAging from "@/features/cxp/routes/CxpAging";

const { csv, cxc, cxp } = vi.hoisted(() => ({ csv: vi.fn(), cxc: vi.fn(), cxp: vi.fn() }));
vi.mock("@/lib/ui/notifyCsvExport", () => ({ downloadCsvWithFeedback: csv }));
vi.mock("@/lib/date/today", () => ({ todayLocalISO: () => "2026-11-04" }));
vi.mock("@/lib/date/mx", () => ({ hoyMx: () => "2026-11-04" }));
vi.mock("@/features/cxc/hooks/useCxcAging", () => ({ useCxcAging: cxc }));
vi.mock("@/features/cxp/hooks/useCxpAging", () => ({ useCxpAging: cxp }));
vi.mock("@/features/cxc/components/cxcAgingColumns", () => ({ buildCxcAgingColumns: () => [] }));
vi.mock("@/features/cxp/components/cxpAgingColumns", () => ({ buildCxpAgingColumns: () => [] }));
vi.mock("@/features/cxc/components/CxcAgingDrillDownDialog", () => ({ CxcAgingDrillDownDialog: () => null }));
vi.mock("@/features/cxp/components/AgingDrillDownDialog", () => ({ AgingDrillDownDialog: () => null }));
vi.mock("@/components/shared/filters/UnifiedFiltersBar", () => ({ UnifiedFiltersBar: () => null }));
vi.mock("@/components/shared/dataTable/ResponsiveDataTable", () => ({
  ResponsiveDataTable: ({ data }: { data: { cliente_nombre?: string; proveedor_nombre?: string }[] }) => <div data-testid="tabla">{data.map((f, i) => <p key={i}>{f.cliente_nombre ?? f.proveedor_nombre}</p>)}</div>,
}));

const base = { moneda: "MXN", saldo_total: 116.04, vigente: 0, d_1_30: 0, d_31_60: 116.04, d_61_90: 0, mas_90: 0, num_facturas: 3 };
const sucursales = Array.from({ length: 9 }, (_, i) => ({ ...base, id: `s${i + 1}`, nombre: `Alfa Sucursal ${i + 1}` }));
const rows = [
  { ...base, id: "a1", nombre: "Alfa Norte" },
  ...sucursales,
  { ...base, id: "a2", nombre: "Alfa Sur" },
  { ...base, id: "a3", nombre: "Alfa Vigente", vigente: 116.04, d_31_60: 0 },
  { ...base, id: "b", nombre: "Beta" },
];
const queryState = { isLoading: false, isError: false, error: null, refetch: vi.fn(), monedas: ["MXN", "USD"], monedaActiva: "MXN", setMoneda: vi.fn(), totales: { ...base, total: 1508.52 } };

beforeEach(() => {
  vi.clearAllMocks();
  cxc.mockReturnValue({ ...queryState, rowsFiltradas: rows.map(r => ({ ...r, cliente_id: r.id, cliente_nombre: r.nombre })) });
  cxp.mockReturnValue({ ...queryState, rowsFiltradas: rows.map(r => ({ ...r, proveedor_id: r.id, proveedor_nombre: r.nombre })) });
});

function wrapper(query: string) {
  const Nuqs = withNuqsTestingAdapter({ hasMemory: true, searchParams: query });
  return ({ children }: { children: ReactNode }) => <Nuqs><MemoryRouter>{children}</MemoryRouter></Nuqs>;
}

describe.each([["CxC", CxcAging], ["CxP", CxpAging]] as const)("CSV Aging %s respeta tabla", (_, Route) => {
  it("exporta todas las páginas que combinan búsqueda y cubeta e identifica su alcance", () => {
    render(<Route />, { wrapper: wrapper("?q=Alfa&cubeta=31_60&ps=10&page=1") });
    const tabla = screen.getByTestId("tabla");
    expect(tabla.querySelectorAll("p")).toHaveLength(1);
    expect(tabla).toHaveTextContent("Alfa Norte");
    expect(tabla).not.toHaveTextContent("Alfa Sur");
    expect(tabla).not.toHaveTextContent("Alfa Sucursal");
    fireEvent.click(screen.getByRole("button", { name: "Exportar CSV" }));
    expect(csv).toHaveBeenCalledWith(expect.objectContaining({ rowCount: 11 }));
    const content: string = csv.mock.lastCall?.[0].csv;
    expect(content).toContain("Alfa Norte");
    expect(content).toContain("Alfa Sur");
    for (const sucursal of sucursales) expect(content).toContain(sucursal.nombre);
    expect(content).toContain("Alfa Norte,MXN,3,0,0,116.04,0,0,116.04,2026-11-04");
    expect(content).not.toContain("Alfa Vigente");
    expect(content).not.toContain("Beta");
    expect(content).toContain("Con saldo en 31-60 días; Búsqueda: Alfa");
    expect(content).toContain("Todas las filas filtradas (sin paginación)");
    expect(content).toContain("2026-11-04");
    expect(screen.getByText(/en todas las páginas/)).toBeInTheDocument();
  });

  it("+90 sin resultados impide exportar deuda de31–60", () => {
    render(<Route />, { wrapper: wrapper("?cubeta=mas_90") });
    const button = screen.getByRole("button", { name: "Exportar CSV" });
    expect(button).toBeDisabled();
    expect(screen.getByTestId("tabla").querySelectorAll("p")).toHaveLength(0);
    fireEvent.click(button);
    expect(csv).not.toHaveBeenCalled();
  });
});


it("CxC bloquea el CSV al actualizar o fallar la consulta, conserva fecha y se recupera", () => {
  const refetch = vi.fn();
  const query = { ...queryState, refetch, rowsFiltradas: [{ ...base, cliente_id: "a1", cliente_nombre: "Alfa Norte" }] };
  cxc.mockReturnValue({ ...query, isFetching: true });
  const { rerender } = render(<CxcAging />, { wrapper: wrapper("") });
  const fecha = screen.getByRole("textbox", { name: "Fecha para antigüedad" });
  const csvButton = screen.getByRole("button", { name: "Exportar CSV" });
  fireEvent.change(fecha, { target: { value: "15/10/2026" } });
  fireEvent.blur(fecha);
  expect(csvButton).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent("Actualizando saldos");
  expect(screen.getByText("Totales de MXN, antes de filtros de clientes.")).toBeInTheDocument();

  cxc.mockReturnValue({ ...query, isError: true });
  rerender(<CxcAging />);
  expect(csvButton).toBeDisabled();
  fireEvent.click(csvButton);
  expect(csv).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
  expect(refetch).toHaveBeenCalledOnce();

  cxc.mockReturnValue(query);
  rerender(<CxcAging />);
  expect(fecha).toHaveValue("15/10/2026");
  expect(csvButton).toBeEnabled();
});

it("CxP aclara que la fecha reclasifica saldos actuales tanto en pantalla como en CSV", () => {
  render(<CxpAging />, { wrapper: wrapper("") });
  expect(screen.getByRole("textbox", { name: "Fecha para antigüedad" })).toBeInTheDocument();
  expect(screen.queryByText("Fecha de corte")).not.toBeInTheDocument();
  const alcance = screen.getByText(/Cartera actual reclasificada por antigüedad/);
  expect(alcance).toHaveTextContent("no es un cierre histórico");
  expect(alcance).toHaveTextContent("Incluye facturas posteriores a la fecha seleccionada");
  fireEvent.click(screen.getByRole("button", { name: "Exportar CSV" }));
  const content: string = csv.mock.lastCall?.[0].csv;
  expect(content).toContain("Fecha para antigüedad");
  expect(content).toContain("Alcance de saldos");
  expect(content).toContain(alcance.textContent);
  expect(content).toContain("116.04");
  expect(csv).toHaveBeenCalledWith(expect.objectContaining({ rowCount: 13 }));
});
