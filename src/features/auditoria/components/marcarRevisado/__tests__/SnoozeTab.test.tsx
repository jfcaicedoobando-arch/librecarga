import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Tabs } from "@/components/ui/tabs";
import type { useMarcarRevisadoController } from "@/features/auditoria/hooks";
import { SnoozeTab } from "../SnoozeTab";

afterEach(cleanup);

function makeCtrl(overrides: Partial<ReturnType<typeof useMarcarRevisadoController>> = {}) {
  return {
    snoozeHasta: "2099-05-10",
    setSnoozeHasta: vi.fn(),
    snoozeMotivo: "Esperando documento del cliente",
    setSnoozeMotivo: vi.fn(),
    snoozeando: false,
    snoozeActivo: false,
    cargando: false,
    handleSnooze: vi.fn(),
    handleQuitarSnooze: vi.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useMarcarRevisadoController>;
}

describe("SnoozeTab", () => {
  it("bloquea Posponer si la fecha es inválida y permite enviarla cuando es válida", () => {
    const ctrl = makeCtrl();
    render(<Tabs value="snooze"><SnoozeTab ctrl={ctrl} /></Tabs>);
    const boton = screen.getByRole("button", { name: "Posponer" });
    expect(boton).toBeEnabled();
    const input = screen.getByLabelText(/Posponer hasta/);
    fireEvent.change(input, { target: { value: "31/02/2099" } });
    fireEvent.blur(input);
    expect(boton).toBeDisabled();
    fireEvent.change(input, { target: { value: "10/05/2099" } });
    fireEvent.blur(input);
    expect(boton).toBeEnabled();
    fireEvent.click(boton);
    expect(ctrl.handleSnooze).toHaveBeenCalledOnce();
  });

  it("muestra Volver a mostrar hallazgo cuando hay snooze activo", () => {
    const ctrl = makeCtrl({ snoozeActivo: true });
    render(<Tabs value="snooze"><SnoozeTab ctrl={ctrl} /></Tabs>);
    fireEvent.click(screen.getByRole("button", { name: "Volver a mostrar hallazgo" }));
    expect(ctrl.handleQuitarSnooze).toHaveBeenCalledOnce();
  });
});
