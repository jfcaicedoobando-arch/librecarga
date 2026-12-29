import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Tabs } from "@/components/ui/tabs";
import { BandejaTabs, type BandejaId } from "../BandejaTabs";
import { FacturacionBandejasTabs } from "../FacturacionBandejasTabs";

const h = vi.hoisted(() => ({ movil: false, error: false, refetch: vi.fn() }));
vi.mock("@/hooks/shared/useIsMobile", () => ({ useIsMobile: () => h.movil }));
vi.mock("../BandejaPorFacturar", () => ({ BandejaPorFacturar: () => <p>embarques-sin-factura</p> }));
vi.mock("../BandejaProformasListas", () => ({ BandejaProformasListas: () => <p>proformas-listas</p> }));
vi.mock("../BandejaPorTimbrar", () => ({ BandejaPorTimbrar: () => <p>por-timbrar</p> }));
vi.mock("../BandejaPorCobrar", () => ({ BandejaPorCobrar: () => <p>por-cobrar</p> }));
vi.mock("../BandejaVencidas", () => ({ BandejaVencidas: () => <p>vencidas</p> }));
vi.mock("../BandejaRepPendientes", () => ({ BandejaRepPendientes: () => <p>rep-pendientes</p> }));
vi.mock("../BandejaRepsHistorico", () => ({ BandejaRepsHistorico: () => <p>reps</p> }));
vi.mock("../../NotasCreditoRecientes", () => ({ NotasCreditoRecientes: () => <p>notas</p> }));
vi.mock("../../TabFacturasEmitidas", () => ({ TabFacturasEmitidas: () => <p>emitidas</p> }));
vi.mock("@/features/facturacion/hooks", () => ({
  useHuecoFacturacionCount: () => ({ data: 0 }),
}));
vi.mock("@/features/facturacion/hooks/useBandejas", () => ({
  useBandejaConteos: () => ({ data: {} }),
}));
vi.mock("@/features/facturacion/hooks/useProformasListas", () => ({
  useProformasListasCount: () => ({ data: 7, isError: h.error, refetch: h.refetch }),
}));

function Navegacion() {
  const [active, setActive] = useState<BandejaId>("por-timbrar");
  return (
    <TooltipProvider>
      <Tabs value={active} onValueChange={(v) => setActive(v as BandejaId)}>
        <BandejaTabs activeBandeja={active} onSelect={setActive} />
        <output data-testid="active">{active}</output>
      </Tabs>
    </TooltipProvider>
  );
}

describe("BandejaTabs", () => {
  it("advierte cuando el conteo de proformas no está actualizado", () => {
    h.error = true;
    render(<Navegacion />);
    expect(screen.getByRole("alert")).toHaveTextContent("últimos disponibles");
    fireEvent.click(screen.getByRole("button", { name: "Reintentar conteos" }));
    expect(h.refetch).toHaveBeenCalledOnce();
    h.error = false;
  });

  it("en móvil permite cancelar con Escape, restaurar foco y elegir cualquier etapa", async () => {
    h.movil = true;
    render(<Navegacion />);
    const selector = screen.getByRole("combobox", { name: "Bandeja de facturación" });
    act(() => selector.focus());
    fireEvent.keyDown(selector, { key: "Enter" });
    expect(await screen.findAllByRole("option")).toHaveLength(9);
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
    await waitFor(() => expect(selector).toHaveFocus());
    expect(screen.getByTestId("active")).toHaveTextContent("por-timbrar");
    fireEvent.keyDown(selector, { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "REPs" }));
    await waitFor(() => expect(selector).toHaveFocus());
    expect(screen.getByTestId("active")).toHaveTextContent("reps");
    h.movil = false;
  });

  it("las flechas cambian de pestaña en la etapa actual y anuncian el criterio", async () => {
    h.movil = false;
    render(<Navegacion />);
    const tab = screen.getByRole("tab", { name: "Por timbrar", selected: true });
    expect(tab).toHaveAccessibleDescription(/Facturas en Borrador/);
    act(() => tab.focus());
    fireEvent.keyDown(tab, { key: "ArrowLeft" });
    await waitFor(() => expect(screen.getByRole("tab", { name: /Proformas listas/, selected: true })).toHaveFocus());
  });
  it("conserva Vencidas al volver a pulsar Cobrar", () => {
    render(<Navegacion />);
    fireEvent.click(screen.getByRole("button", { name: "Cobrar" }));
    fireEvent.mouseDown(screen.getByRole("tab", { name: /^Vencidas/ }), { button: 0, ctrlKey: false });
    expect(screen.getByTestId("active")).toHaveTextContent("vencidas");
    fireEvent.click(screen.getByRole("button", { name: "Cobrar", pressed: true }));
    expect(screen.getByTestId("active")).toHaveTextContent("vencidas");
  });

  it("mantiene las nueve bandejas accesibles en tres etapas compactas", () => {
    render(<Navegacion />);
    expect(screen.getByRole("tab", { name: /por timbrar/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cobrar" }));
    expect(screen.getByTestId("active")).toHaveTextContent("por-cobrar");
    expect(screen.getByRole("tab", { name: /rep pendientes/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Histórico" }));
    expect(screen.getByTestId("active")).toHaveTextContent("emitidas");
    expect(screen.getByRole("tab", { name: /notas de crédito/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^REPs/i })).toBeInTheDocument();
  });

  it.each(["embarques-sin-factura", "proformas-listas", "por-timbrar", "por-cobrar", "vencidas",
    "rep-pendientes", "emitidas", "notas", "reps"] as const)("asocia el panel %s a la única pestaña seleccionada", async id => {
    const filtros = { search: "", setSearch: vi.fn(), filterEstado: "todos", filterCliente: "todos", setFilter: vi.fn(),
      fechaDesde: "", setFechaDesde: vi.fn(), fechaHasta: "", setFechaHasta: vi.fn(), rangoInvertido: false,
      limpiarRango: vi.fn(), clientes: [], onClear: vi.fn() };
    const tabla = { columns: [], data: [], facturasFiltradas: [], totalFacturas: 0, isLoading: false, page: 0,
      totalPages: 1, setPage: vi.fn(), pageSize: 100, setPageSize: vi.fn() };
    const acciones = { exportarFacturasCsv: vi.fn(), exportarLayoutContable: vi.fn(), exportando: false, exportacionDeshabilitada: false };
    render(<FacturacionBandejasTabs activeBandeja={id} setActiveBandeja={vi.fn()} emitidas={{ filtros, tabla, acciones }} />);
    const tab = screen.getByRole("tab", { selected: true });
    const panel = screen.getByRole("tabpanel");
    expect(tab).toHaveAttribute("aria-controls", panel.id);
    expect(panel).toHaveAttribute("aria-labelledby", tab.id);
    expect(panel).toContainElement(await screen.findByText(id, { selector: "p" }));
  });
});
