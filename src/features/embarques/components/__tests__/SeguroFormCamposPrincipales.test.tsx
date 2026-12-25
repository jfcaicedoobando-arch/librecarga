import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { SeguroFormCamposPrincipales } from "../SeguroFormCamposPrincipales";

describe("SeguroFormCamposPrincipales", () => {
  it("actualiza vigencia desde y vigencia hasta", () => {
    const setField = vi.fn();
    render(
      <SeguroFormCamposPrincipales
        form={{
          aseguradora: "AXA",
          numero_poliza: "POL-1",
          vigencia_desde: "",
          vigencia_hasta: "",
          moneda: "USD",
          prima: 500,
          suma_asegurada: 10000,
          deducible: 0,
          cobertura_descripcion: null,
          certificado_url: null,
          contacto: null,
          notas: null,
          proveedor_factura_id: null,
        }}
        setField={setField}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Vigencia desde/i), { target: { value: "01/04/2026" } });
    fireEvent.change(screen.getByLabelText(/Vigencia hasta/i), { target: { value: "31/12/2026" } });

    expect(setField).toHaveBeenCalledWith("vigencia_desde", "2026-04-01");
    expect(setField).toHaveBeenCalledWith("vigencia_hasta", "2026-12-31");
  });
});
