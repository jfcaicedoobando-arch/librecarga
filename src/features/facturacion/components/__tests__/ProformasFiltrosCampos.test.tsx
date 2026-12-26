import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProformasFiltrosCampos } from "../ProformasFiltrosCampos";

const baseProps = {
  search: "",
  onSearchChange: vi.fn(),
  filtroEstado: "todas",
  onFiltroEstadoChange: vi.fn(),
  filtroCliente: "todos",
  onFiltroClienteChange: vi.fn(),
  filtroOperador: "todos",
  onFiltroOperadorChange: vi.fn(),
  fechaDesde: "",
  onFechaDesdeChange: vi.fn(),
  fechaHasta: "",
  onFechaHastaChange: vi.fn(),
  clientes: [],
  operadores: ["Op 1"],
};

describe("ProformasFiltrosCampos accesibilidad y fechas", () => {
  it("ProformasFiltrosCampos quita title nativo en selects inline y renderiza labels en stacked-all", () => {
    const { rerender } = render(<ProformasFiltrosCampos {...baseProps} layout="inline" />);
    expect(screen.getByRole("combobox", { name: "Estado de la proforma" })).not.toHaveAttribute("title");
    expect(screen.getByRole("combobox", { name: "Cliente" })).not.toHaveAttribute("title");

    rerender(<ProformasFiltrosCampos {...baseProps} layout="stacked-all" />);
    expect(screen.getByRole("combobox", { name: "Operador" })).not.toHaveAttribute("title");
    expect(screen.getByRole("textbox", { name: "Emisión desde" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Emisión hasta" })).toBeInTheDocument();
  });

  it("ProformasFiltrosCampos propaga onInvalidChange en fechas desde y hasta en stacked-secondary", () => {
    const onDesdeInv = vi.fn();
    const onHastaInv = vi.fn();
    render(
      <ProformasFiltrosCampos
        {...baseProps}
        layout="stacked-secondary"
        onFechaDesdeInvalidChange={onDesdeInv}
        onFechaHastaInvalidChange={onHastaInv}
      />,
    );
    const desde = screen.getByRole("textbox", { name: "Emisión desde" });
    const hasta = screen.getByRole("textbox", { name: "Emisión hasta" });
    fireEvent.change(desde, { target: { value: "99/99/9999" } });
    fireEvent.blur(desde);
    expect(onDesdeInv).toHaveBeenLastCalledWith(true);

    fireEvent.change(hasta, { target: { value: "99/99/9999" } });
    fireEvent.blur(hasta);
    expect(onHastaInv).toHaveBeenLastCalledWith(true);
  });
});
