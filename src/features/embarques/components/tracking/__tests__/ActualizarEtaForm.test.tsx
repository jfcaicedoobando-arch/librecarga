/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ActualizarEtaForm } from "../ActualizarEtaForm";

describe("ActualizarEtaForm", () => {
  it("permite enviar una ETA válida distinta a la actual", async () => {
    const onSubmit = vi.fn();
    render(
      <ActualizarEtaForm
        etaActual="2026-11-18"
        isPending={false}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    );

    const fecha = screen.getByLabelText("Nuevo ETA *");
    const fuente = screen.getByLabelText("Motivo o fuente (obligatorio)");
    fireEvent.change(fecha, { target: { value: "20/11/2026" } });
    fireEvent.change(fuente, { target: { value: "Agente Ningbo" } });

    const submit = screen.getByRole("button", { name: "Actualizar ETA" });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);

    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(
      { fecha: "2026-11-20", fuente: "Agente Ningbo" },
    ));
  });

  it("bloquea el envío cuando el texto de fecha es inválido", async () => {
    const onSubmit = vi.fn();
    render(
      <ActualizarEtaForm
        etaActual="2026-11-18"
        isPending={false}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText("Nuevo ETA *"), { target: { value: "99/99/2026" } });
    fireEvent.change(screen.getByLabelText("Motivo o fuente (obligatorio)"), { target: { value: "Aviso naviera" } });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Actualizar ETA" })).toBeDisabled();
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
