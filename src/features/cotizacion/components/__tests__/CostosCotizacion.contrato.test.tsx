import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import SeccionCostosInternosPLUnificado from "../SeccionCostosInternosPLUnificado";
import { mapearConceptosAFilas } from "../../domain/mapearCostosDetalle";
import type { ConceptoVentaCotizacion } from "../../types";

vi.mock("../SeccionCostosInternosPLLocal", () => ({ default: () => <p>Edición local</p> }));
vi.mock("../SeccionCostosInternosPLDetalle", () => ({
  default: ({ conceptosUSD, conceptosMXN }: {
    conceptosUSD: readonly ConceptoVentaCotizacion[];
    conceptosMXN: readonly ConceptoVentaCotizacion[];
  }) => <ul>{mapearConceptosAFilas(conceptosUSD, conceptosMXN)
    .map((fila) => <li key={fila.moneda}>{fila.moneda} {fila.concepto}</li>)}</ul>,
}));

it("abre el detalle con conceptos de ambas monedas sin modificar la cotización guardada", () => {
  const fila = { cantidad: 1, precio_unitario: 120, total: 120, unidad_medida: "Servicio", aplica_iva: false };
  const usd: readonly ConceptoVentaCotizacion[] = Object.freeze([{ ...fila, descripcion: "Flete", moneda: "USD" }]);
  const mxn: readonly ConceptoVentaCotizacion[] = Object.freeze([{ ...fila, descripcion: "Entrega", moneda: "MXN" }]);
  render(<SeccionCostosInternosPLUnificado tipo="detalle" cotizacionId="cot1" estadoCotizacion="Borrador"
    conceptosUSD={usd} conceptosMXN={mxn} />);
  expect(screen.getByText("USD Flete")).toBeInTheDocument();
  expect(screen.getByText("MXN Entrega")).toBeInTheDocument();
  expect(screen.queryByText("Edición local")).not.toBeInTheDocument();
});
