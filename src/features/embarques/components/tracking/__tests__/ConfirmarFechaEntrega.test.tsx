import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ConfirmarFechaEntrega } from "../ConfirmarFechaEntrega";

vi.mock("@/hooks/shared/useDiaNegocio", () => ({
  useDiaNegocio: () => "2026-10-15",
}));

describe("ConfirmarFechaEntrega", () => {
  it("confirma la entrega con la fecha efectiva válida", () => {
    const confirmar = vi.fn();
    const cerrar = vi.fn();
    render(<ConfirmarFechaEntrega fechaLlegada="2026-10-10" confirmar={confirmar} cerrar={cerrar} />);

    fireEvent.click(screen.getByRole("button", { name: "Marcar Entregado" }));
    expect(confirmar).toHaveBeenCalledExactlyOnceWith("2026-10-15");
    expect(cerrar).not.toHaveBeenCalled();
  });

  it("invoca cerrar al presionar Cancelar cuando no está guardando", () => {
    const cerrar = vi.fn();
    render(<ConfirmarFechaEntrega confirmar={vi.fn()} cerrar={cerrar} />);

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(cerrar).toHaveBeenCalledTimes(1);
  });

  it("bloquea el envío cuando la fecha capturada tiene formato inválido", () => {
    const confirmar = vi.fn();
    render(<ConfirmarFechaEntrega fechaLlegada="2026-10-10" confirmar={confirmar} cerrar={vi.fn()} />);

    const campo = screen.getByLabelText("Fecha efectiva de entrega");
    fireEvent.change(campo, { target: { value: "99/99/9999" } });
    fireEvent.blur(campo);
    expect(screen.getByRole("button", { name: "Marcar Entregado" })).toBeDisabled();
    fireEvent.submit(campo.closest("form")!);
    expect(confirmar).not.toHaveBeenCalled();
  });
});
