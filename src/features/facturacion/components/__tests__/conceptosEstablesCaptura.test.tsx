import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { FacturaManualConceptosTable } from "../FacturaManualConceptosTable";
import { NotaCreditoConceptosEditor } from "../detalle/NotaCreditoConceptosEditor";
import type { ConceptoManualInput } from "@/features/facturacion/services/facturaManual";
import type { ConceptoNotaCredito } from "@/features/facturacion/services/notasCredito";

vi.mock("@/features/configuracion", () => ({ useIvaFronteraHabilitada: () => false }));

function FacturaHarness() {
  const [conceptos, setConceptos] = useState<ConceptoManualInput[]>([
    { descripcion: "Concepto A", cantidad: 1, precio_unitario: 100, clave_sat: "78101800", tipo_iva: "gravado_16" },
    { descripcion: "Concepto B", cantidad: 1, precio_unitario: 200, clave_sat: "78101800", tipo_iva: "gravado_16" },
  ]);
  return <FacturaManualConceptosTable conceptos={conceptos} moneda="MXN" onChange={setConceptos} />;
}

function NotaCreditoHarness() {
  const [conceptos, setConceptos] = useState<ConceptoNotaCredito[]>([
    { descripcion: "NC A", cantidad: 1, precio_unitario: 50, es_manual: true, tipo_iva: "gravado_16", tasa_iva: 0.16 },
    { descripcion: "NC B", cantidad: 1, precio_unitario: 80, es_manual: true, tipo_iva: "gravado_16", tasa_iva: 0.16 },
  ]);
  return (
    <NotaCreditoConceptosEditor
      conceptos={conceptos}
      monedaFactura="MXN"
      onAdd={() => {}}
      onUpdate={(i, patch) => setConceptos((prev) => prev.map((c, idx) => (idx === i ? { ...c, ...patch } : c)))}
      onRemove={(i) => setConceptos((prev) => prev.filter((_, idx) => idx !== i))}
    />
  );
}

describe("facturación · claves estables al eliminar conceptos", () => {
  it("mantiene el DOM y el texto decimal sin confirmar de FacturaManualConceptosTable al borrar el concepto 1", () => {
    render(<FacturaHarness />);
    const precio2 = screen.getByLabelText("Precio unitario del concepto 2");
    fireEvent.change(precio2, { target: { value: "250." } });
    expect(precio2).toHaveValue("250.");

    fireEvent.click(screen.getByRole("button", { name: "Eliminar concepto 1" }));

    const sobreviviente = screen.getByLabelText("Precio unitario del concepto 1");
    expect(sobreviviente).toBe(precio2);
    expect(sobreviviente).toHaveValue("250.");
  });

  it("mantiene el DOM y el texto decimal sin confirmar de NotaCreditoConceptosEditor al borrar el concepto 1", () => {
    render(<NotaCreditoHarness />);
    const precio2 = screen.getAllByLabelText("Precio unitario")[1];
    fireEvent.change(precio2, { target: { value: "95." } });
    expect(precio2).toHaveValue("95.");

    fireEvent.click(screen.getByRole("button", { name: "Eliminar concepto 1" }));

    const sobreviviente = screen.getAllByLabelText("Precio unitario")[0];
    expect(sobreviviente).toBe(precio2);
    expect(sobreviviente).toHaveValue("95.");
  });
});
