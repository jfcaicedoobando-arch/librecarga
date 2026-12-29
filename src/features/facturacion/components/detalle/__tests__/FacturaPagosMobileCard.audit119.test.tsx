/** @vitest-environment jsdom */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FacturaPagosMobileCard } from "../FacturaPagosMobileCard";
import { formatCurrency } from "@/lib/formatters";
vi.mock("../PagoRepCell", () => ({ PagoRepCell: () => null }));
const base = { id: "p1", fecha_pago: "2026-10-05", monto: 20, monto_aplicado_factura: 1, moneda: "MXN", forma_pago: "03" };
const props = { facturaId: "f1", monedaFactura: "USD", canEdit: false, onEliminar: vi.fn(), onCancelarRep: vi.fn(), onPreviewRep: vi.fn() };
describe("AUD119: aplicado en cada tarjeta responsive", () => {
  it("cerrar Más acciones con Escape devuelve el foco al botón sin tocar el cobro", async () => {
    const onEliminar = vi.fn();
    render(<FacturaPagosMobileCard row={base} {...props} canEdit onEliminar={onEliminar} />);
    const trigger = screen.getByRole("button", { name: "Más acciones del pago" });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.keyDown(await screen.findByRole("menuitem", { name: "Eliminar pago" }), { key: "Escape" });
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onEliminar).not.toHaveBeenCalled();
  });
  it("resume sólo importes idénticos en la misma moneda", () => {
    render(<FacturaPagosMobileCard row={{ ...base, moneda: "USD", monto: 1 }} {...props} />);
    expect(screen.getByText("Recibido y aplicado")).toBeInTheDocument();
    expect(screen.getByText(formatCurrency(1, "USD"))).toBeInTheDocument();
  });
  it("conserva recibido MXN20 y aplicado USD1 sin deducir del pie", () => {
    render(<FacturaPagosMobileCard row={base} {...props} />);
    expect(screen.getByText("Aplicado")).toBeInTheDocument();
    expect(screen.getByText(formatCurrency(20, "MXN"))).toBeInTheDocument();
    expect(screen.getByText(formatCurrency(1, "USD"))).toBeInTheDocument();
  });
  it("un REP anulado muestra aplicado cero y mantiene el importe histórico", () => {
    render(<FacturaPagosMobileCard row={{ ...base, estado_rep: "Cancelado" }} {...props} />);
    expect(screen.getByText("Anulado")).toBeInTheDocument();
    expect(screen.getByText(formatCurrency(20, "MXN"))).toBeInTheDocument();
    expect(screen.getByText(formatCurrency(0, "USD"))).toBeInTheDocument();
  });
  it("permite eliminar pago sin REP vivo y detiene propagación", async () => {
    const onEliminar = vi.fn();
    render(<FacturaPagosMobileCard row={base} {...props} canEdit onEliminar={onEliminar} />);
    fireEvent.keyDown(screen.getAllByRole("button", { name: "Más acciones del pago" })[0], { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Eliminar pago" }));
    expect(onEliminar).toHaveBeenCalledWith("p1");
  });
});
