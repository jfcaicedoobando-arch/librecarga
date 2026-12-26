import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { TabFacturasEmitidas } from "../TabFacturasEmitidas";
vi.mock("@/hooks/shared", () => ({ usePermissions: () => ({ canEmitirFactura: true }) }));
vi.mock("@/components/shared/dataTable/ResponsiveDataTable", () => ({ ResponsiveDataTable: ({ emptyState }: { emptyState: React.ReactNode }) => emptyState }));
vi.mock("../FacturasMasivasToolbar", () => ({ FacturasMasivasToolbar: () => null }));
vi.mock("../FacturasEmitidasFooter", () => ({ FacturasEmitidasFooter: () => null }));
vi.mock("../DialogDescargarZipMes", () => ({ DialogDescargarZipMes: ({ open }: { open: boolean }) => (open ? <div role="dialog">ZIP del mes abierto</div> : null) }));
vi.mock("@/components/shared/filters/UnifiedFiltersBar", () => ({ UnifiedFiltersBar: ({ secondary }: { secondary: React.ReactNode }) => secondary }));
vi.mock("@/components/empty/EmptyState", () => ({ default: ({ title, primaryAction }: { title: string; primaryAction?: { label: string; onClick: () => void } }) => <div><h2>{title}</h2>{primaryAction && <button onClick={primaryAction.onClick}>{primaryAction.label}</button>}</div> }));
const makeProps = () => ({
  filtros: { search: "", setSearch: vi.fn(), filterEstado: "todos", filterCliente: "todos", setFilter: vi.fn(), fechaDesde: "", setFechaDesde: vi.fn(), fechaHasta: "", setFechaHasta: vi.fn(), rangoInvertido: false, limpiarRango: vi.fn(), clientes: [], onClear: vi.fn() },
  tabla: { columns: [], data: [], facturasFiltradas: [], totalFacturas: 0, isLoading: false, page: 0, totalPages: 1, setPage: vi.fn(), pageSize: 100, setPageSize: vi.fn() },
  acciones: { exportarFacturasCsv: vi.fn(), exportarLayoutContable: vi.fn(), onCreateNew: vi.fn(), exportando: false, exportacionDeshabilitada: false },
});
describe("Emitidas: vacío filtrado", () => {
  it.each(["filterEstado", "filterCliente", "fechaDesde", "fechaHasta", "search"] as const)("%s ofrece limpiar, no crear otra factura", (field) => {
    const props = makeProps(); props.filtros[field] = field === "filterEstado" ? "Emitida" : "valor";
    render(<TabFacturasEmitidas {...props} />);
    expect(screen.getByRole("heading", { name: "No se encontraron facturas" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Nueva factura" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }));
    expect(props.filtros.onClear).toHaveBeenCalledOnce();
  });
  it("el verdadero vacío conserva la acción crear", () => {
    render(<TabFacturasEmitidas {...makeProps()} />);
    expect(screen.getByRole("heading", { name: "Aún no hay facturas" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Nueva factura" })).toBeInTheDocument();
  });

  it("explica un rango invertido y permite quitar solo ese rango", () => {
    const props = makeProps();
    Object.assign(props.filtros, { fechaDesde: "2026-11-20", fechaHasta: "2026-11-10", rangoInvertido: true });
    render(<TabFacturasEmitidas {...props} />);
    expect(screen.getByRole("alert")).toHaveTextContent("La fecha final de emisión es anterior a la inicial.");
    expect(screen.queryByRole("heading", { name: "No se encontraron facturas" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Quitar rango de emisión" }));
    expect(props.filtros.limpiarRango).toHaveBeenCalledOnce();
    expect(props.filtros.onClear).not.toHaveBeenCalled();
  });

  it("asocia cada fecha a su etiqueta visible", () => {
    render(<TabFacturasEmitidas {...makeProps()} />);
    expect(screen.getByRole("textbox", { name: "Emisión desde" })).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Emisión hasta" })).toBeVisible();
  });

  it("TabFacturasEmitidas deshabilita exportaciones filtradas cuando una fecha escrita es invalida", async () => {
    render(<TabFacturasEmitidas {...makeProps()} />);
    const desde = screen.getByRole("textbox", { name: "Emisión desde" });
    fireEvent.change(desde, { target: { value: "99/99/9999" } });
    fireEvent.blur(desde);
    fireEvent.keyDown(screen.getByRole("button", { name: "Exportar" }), { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "CSV de resultados filtrados" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitem", { name: "Layout de resultados filtrados" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitem", { name: "ZIP del mes (PAC)" })).not.toHaveAttribute("aria-disabled", "true");
  });

  it("mantiene ZIP del mes independiente del rango invertido", async () => {
    const props = makeProps();
    props.filtros.rangoInvertido = true;
    render(<TabFacturasEmitidas {...props} />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Exportar" }), { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "CSV de resultados filtrados" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitem", { name: "Layout de resultados filtrados" })).toHaveAttribute("aria-disabled", "true");
    const zipItem = screen.getByRole("menuitem", { name: "ZIP del mes (PAC)" });
    expect(zipItem).not.toHaveAttribute("aria-disabled", "true");
    fireEvent.click(zipItem);
    expect(await screen.findByRole("dialog")).toHaveTextContent("ZIP del mes abierto");
  });
});
