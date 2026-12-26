import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProgramarPagoDialog } from "../ProgramarPagoDialog";

describe("ProgramarPagoDialog", () => {
  it("actualiza la fecha, confirma el formulario y resetea el estado al cerrar", () => {
    const onFechaChange = vi.fn();
    const onConfirmar = vi.fn();
    const onOpenChange = vi.fn();

    const { rerender } = render(
      <ProgramarPagoDialog
        open
        onOpenChange={onOpenChange}
        cantidad={2}
        fechaProgramada="2026-10-20"
        onFechaChange={onFechaChange}
        isRunning={false}
        onConfirmar={onConfirmar}
      />,
    );

    const input = screen.getByLabelText("Fecha de pago");
    fireEvent.change(input, { target: { value: "22/10/2026" } });
    fireEvent.blur(input);
    expect(onFechaChange).toHaveBeenCalledWith("2026-10-22");

    fireEvent.submit(input.closest("form")!);
    expect(onConfirmar).toHaveBeenCalledOnce();

    fireEvent.change(input, { target: { value: "99/99/2026" } });
    fireEvent.blur(input);
    expect(screen.getByRole("button", { name: "Confirmar programación" })).toBeDisabled();
    fireEvent.submit(input.closest("form")!);
    expect(onConfirmar).toHaveBeenCalledOnce();

    rerender(
      <ProgramarPagoDialog
        open={false}
        onOpenChange={onOpenChange}
        cantidad={2}
        fechaProgramada="2026-10-20"
        onFechaChange={onFechaChange}
        isRunning={false}
        onConfirmar={onConfirmar}
      />,
    );

    rerender(
      <ProgramarPagoDialog
        open
        onOpenChange={onOpenChange}
        cantidad={2}
        fechaProgramada="2026-10-20"
        onFechaChange={onFechaChange}
        isRunning={false}
        fallos={[{ id: "fac-12345678", folio: "FP-99", error: "Sin presupuesto" }]}
        onConfirmar={onConfirmar}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("FP-99");
    expect(screen.getByRole("button", { name: "Reintentar facturas pendientes" })).toBeEnabled();
  });

  it("ProgramarPagoDialog muestra elipsis tipográfica en el botón mientras está en ejecución", () => {
    const { rerender } = render(
      <ProgramarPagoDialog
        open
        onOpenChange={vi.fn()}
        cantidad={3}
        fechaProgramada="2026-10-20"
        onFechaChange={vi.fn()}
        isRunning
        progreso={{ hecho: 1, total: 3 }}
        onConfirmar={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: /Programando \(1\/3\)…/ })).toBeDisabled();

    rerender(
      <ProgramarPagoDialog
        open
        onOpenChange={vi.fn()}
        cantidad={3}
        fechaProgramada="2026-10-20"
        onFechaChange={vi.fn()}
        isRunning
        progreso={null}
        onConfirmar={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: /Programando \(0\/3\)…/ })).toBeDisabled();
  });

  it("ProgramarPagoDialog usa elipsis tipográfica en el progreso al ejecutar", () => {
    const { rerender } = render(
      <ProgramarPagoDialog
        open
        onOpenChange={vi.fn()}
        cantidad={3}
        fechaProgramada="2026-10-20"
        onFechaChange={vi.fn()}
        isRunning
        progreso={{ hecho: 1, total: 2 }}
        onConfirmar={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: /Programando \(1\/2\)…/ })).toBeDisabled();

    rerender(
      <ProgramarPagoDialog
        open
        onOpenChange={vi.fn()}
        cantidad={3}
        fechaProgramada="2026-10-20"
        onFechaChange={vi.fn()}
        isRunning
        onConfirmar={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: /Programando \(0\/3\)…/ })).toBeDisabled();
  });
});
