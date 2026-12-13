import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { NotaCreditoConceptosEditor } from "../NotaCreditoConceptosEditor";

vi.mock("@/features/configuracion", () => ({ useIvaFronteraHabilitada: () => false }));

it("FIN-07 admite una reversión parcial con seis decimales de cantidad", () => {
  const onUpdate = vi.fn();
  render(<NotaCreditoConceptosEditor conceptos={[{ descripcion: "Flete", cantidad: 0.123456,
    precio_unitario: 100000, tipo_iva: "tasa_0" }]} monedaFactura="MXN" onUpdate={onUpdate}
    onAdd={vi.fn()} onRemove={vi.fn()} />);
  const cantidad = screen.getByRole("textbox", { name: "Cantidad" });
  fireEvent.change(cantidad, { target: { value: "0.123455" } });
  expect(onUpdate).toHaveBeenLastCalledWith(0, { cantidad: 0.123455 });
  fireEvent.change(cantidad, { target: { value: "0.1234551" } });
  expect(onUpdate).toHaveBeenCalledTimes(1);
});
