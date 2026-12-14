import { render, screen } from "@testing-library/react";
import { it, expect } from "vitest";
import PortalFacturaConceptosTable from "../PortalFacturaConceptosTable";

it("admite decimales históricos y evita mostrar un desglose financiero parcial", () => {
  const flete = { descripcion: "Flete aéreo", importe: "100.25", cantidad: 1 };
  const view = (conceptos: unknown[]) => (
    <PortalFacturaConceptosTable snapshot={{ conceptos }} moneda="MXN" pdfDisponible />
  );
  const { rerender } = render(view([flete]));
  expect(screen.getAllByText("Flete aéreo")).toHaveLength(2);
  expect(screen.getAllByText(/100\.25/).length).toBeGreaterThanOrEqual(2);
  rerender(view([flete, { importe: true }]));
  expect(screen.queryByText("Flete aéreo")).not.toBeInTheDocument();
  expect(screen.getByText(/Consulta el PDF/)).toBeVisible();
});
