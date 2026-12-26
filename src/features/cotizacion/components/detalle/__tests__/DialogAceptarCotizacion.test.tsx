import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DialogAceptarCotizacion } from "../DialogAceptarCotizacion";

it.each([true, false])("explica el borrador y la confirmación de Operaciones con oportunidad: %s", (tieneOportunidad) => {
  render(<DialogAceptarCotizacion
    open onOpenChange={vi.fn()} onConfirmar={vi.fn()} enviando={false} cargandoMoneda={false}
    tieneOportunidad={tieneOportunidad} hayChoqueMoneda={false} monedaCotizacion="USD" monedaOportunidad="USD"
  />);
  const dialogo = screen.getByRole("alertdialog");
  expect(dialogo).toHaveAccessibleDescription(/Si se genera un embarque automáticamente.*borrador.*Operaciones lo revise y confirme/);
  expect(dialogo).toHaveTextContent("un usuario autorizado podrá crearlo");
  expect(dialogo.textContent?.includes("oportunidad se cerrará como Ganada")).toBe(tieneOportunidad);
});

it("COM-H01 explica la corrección en CRM y deshabilita aceptar moneda distinta", () => {
  render(<DialogAceptarCotizacion open onOpenChange={vi.fn()} onConfirmar={vi.fn()} enviando={false}
    cargandoMoneda={false} tieneOportunidad hayChoqueMoneda monedaCotizacion="USD" monedaOportunidad="MXN" />);
  expect(screen.getByRole("alertdialog")).toHaveTextContent("Revisa la moneda y los importes en CRM");
  expect(screen.getByRole("button", { name: "Aceptar cotización" })).toBeDisabled();
});

it("cierra con Cancelar cuando no está enviando y bloquea el cierre mientras envía", () => {
  const onOpenChange = vi.fn();
  const { rerender } = render(<DialogAceptarCotizacion open onOpenChange={onOpenChange} onConfirmar={vi.fn()} enviando={false}
    cargandoMoneda={false} tieneOportunidad={false} hayChoqueMoneda={false} monedaCotizacion="USD" monedaOportunidad={null} />);

  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);

  onOpenChange.mockClear();
  rerender(<DialogAceptarCotizacion open onOpenChange={onOpenChange} onConfirmar={vi.fn()} enviando
    cargandoMoneda={false} tieneOportunidad={false} hayChoqueMoneda={false} monedaCotizacion="USD" monedaOportunidad={null} />);
  fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
  expect(onOpenChange).not.toHaveBeenCalled();
});
