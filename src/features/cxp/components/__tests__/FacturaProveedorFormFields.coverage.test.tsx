import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FacturaFormValues } from "@/features/cxp/types";
import { MonedaImportesSection } from "../FacturaProveedorFormFields.moneda";
import { NotasSection } from "../FacturaProveedorFormFields.sections";

afterEach(cleanup);

const baseValues: FacturaFormValues = {
  provId: "p1", provNombre: "Prov", categoriaId: "", folio: "A-1", emision: "2026-10-20", diasCredito: 30, vencimiento: "2026-11-19",
  moneda: "MXN", tc: "", subtotal: "100", iva: "16", ieps: "", retenciones: "", notas: "",
};

describe("FacturaProveedorFormFields cobertura", () => {
  it("permite capturar IEPS y retenciones asociadas a su etiqueta en MonedaImportesSection", () => {
    const onChange = vi.fn();
    render(<MonedaImportesSection values={baseValues} onChange={onChange} />);
    const ieps = screen.getByLabelText("IEPS");
    fireEvent.change(ieps, { target: { value: "5" } });
    fireEvent.blur(ieps);
    expect(onChange).toHaveBeenCalledWith("ieps", "5");
    const retenciones = screen.getByLabelText("Retenciones");
    fireEvent.change(retenciones, { target: { value: "10" } });
    fireEvent.blur(retenciones);
    expect(onChange).toHaveBeenCalledWith("retenciones", "10");
  });

  it("permite desplegar NotasSection y editar el campo Notas ligado a su etiqueta", () => {
    const onChange = vi.fn();
    render(<NotasSection value="" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: /Notas \(opcional\)/ }));
    fireEvent.change(screen.getByLabelText("Notas"), { target: { value: "Obs" } });
    expect(onChange).toHaveBeenCalledWith("Obs");
  });
});
