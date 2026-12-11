import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import TablaCostosDetalle from "../TablaCostosDetalle";
import SeccionTarifasInformativas from "../informativa/SeccionTarifasInformativas";
import { calcTotalsPL } from "../costosPLTypes";
import { nuevaTarifaInformativa } from "@/features/cotizacion/types";

function CostosDetalleHarness() {
  const [filas, setFilas] = useState([
    {
      concepto: "Flete",
      moneda: "USD" as const,
      proveedor: "Naviera",
      cantidad: 1,
      costo_unitario: 0,
      venta: 0,
    },
  ]);
  const totales = calcTotalsPL(
    filas.map((f) => ({ cantidad: f.cantidad, costo: f.costo_unitario, venta: f.venta })),
  );
  return (
    <TablaCostosDetalle
      filas={filas}
      filasMoneda={filas}
      moneda="USD"
      title="Costos en USD"
      icon={null}
      totales={totales}
      canEdit
      onUpdate={(gi, field, val) =>
        setFilas((prev) =>
          prev.map((f, i) =>
            i === gi
              ? { ...f, [field]: field === "costo_unitario" || field === "venta" ? parseFloat(val) || 0 : val }
              : f,
          ),
        )
      }
    />
  );
}

function InformativasHarness() {
  const [tarifas, setTarifas] = useState([nuevaTarifaInformativa()]);
  return <SeccionTarifasInformativas tarifas={tarifas} onChange={setTarifas} />;
}

describe("cotización · captura decimal con buffer en detalle e informativas", () => {
  it("conserva 12. y 12.0 al teclear 12.05 en Costo unitario y Venta total de escritorio y móvil", () => {
    render(<CostosDetalleHarness />);

    const tabla = within(screen.getByRole("table", { name: "Costos de escritorio en USD" }));
    for (const label of ["Costo unitario de Flete", "Venta total de Flete"]) {
      const input = tabla.getByLabelText(label);
      for (const val of ["12", "12.", "12.0", "12.05"]) {
        fireEvent.change(input, { target: { value: val } });
        expect(input).toHaveValue(val);
      }
    }

    const movil = within(screen.getByRole("list", { name: "Costos móviles en USD" }));
    for (const label of ["Costo unitario de Flete", "Venta total de Flete"]) {
      const input = movil.getByLabelText(label);
      for (const val of ["9", "9.", "9.0", "9.05"]) {
        fireEvent.change(input, { target: { value: val } });
        expect(input).toHaveValue(val);
      }
    }
  });

  it("conserva 12. y 12.0 al teclear 12.05 en Precio de SeccionTarifasInformativas", () => {
    render(<InformativasHarness />);
    const precio = screen.getByLabelText("Precio de la tarifa 1");
    for (const val of ["12", "12.", "12.0", "12.05"]) {
      fireEvent.change(precio, { target: { value: val } });
      expect(precio).toHaveValue(val);
    }
  });
});
