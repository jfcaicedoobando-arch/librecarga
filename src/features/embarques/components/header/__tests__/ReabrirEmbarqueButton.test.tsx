import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ReabrirEmbarqueButton } from "../ReabrirEmbarqueButton";

it("explica el regreso a Por liquidar y las comisiones provisionales antes de exigir un motivo", async () => {
  const enviar = vi.fn().mockResolvedValue(true);
  render(<ReabrirEmbarqueButton expediente="EXP-QA" reabriendoEstado={false} onReabrir={enviar} />);
  fireEvent.click(screen.getByRole("button", { name: "Reabrir" }));
  const dialogo = screen.getByRole("alertdialog");
  expect(dialogo).toHaveTextContent("EXP-QA volverá a Por liquidar");
  expect(dialogo).toHaveTextContent("Las comisiones pasarán a ser provisionales hasta el nuevo cierre");
  const confirmar = within(dialogo).getByRole("button", { name: "Reabrir" });
  expect(confirmar).toBeDisabled();
  const motivo = "Revisar el costo y la factura del agente";
  fireEvent.change(within(dialogo).getByLabelText("Motivo de la reapertura"), { target: { value: "  " + motivo + "  " } });
  expect(confirmar).toBeEnabled();
  expect(enviar).not.toHaveBeenCalled();
  fireEvent.click(confirmar);
  await waitFor(() => expect(enviar).toHaveBeenCalledExactlyOnceWith(motivo));
});
