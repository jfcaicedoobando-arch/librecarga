import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { buildCxcAgingDrillDownColumns } from "../cxcAgingDrillDownColumns";
import type { FacturaCobranza } from "@/features/facturacion/services/cobranza";

type CellRenderer = (ctx: { row: { original: FacturaCobranza } }) => ReactNode;

const factura = {
  id: "fac-1",
  numero: "A-100",
  expediente: "EXP-42",
  fecha_emision: "2026-09-01",
  fecha_vencimiento: "2026-09-30",
  dias_vencido: 15,
  saldo: 1250.5,
  moneda: "MXN",
} as unknown as FacturaCobranza;

describe("buildCxcAgingDrillDownColumns", () => {
  const cols = buildCxcAgingDrillDownColumns();
  const renderCol = (id: string, row: FacturaCobranza) => {
    const col = cols.find((c) => c.id === id);
    return (col?.cell as CellRenderer)({ row: { original: row } });
  };

  it("renderiza factura, expediente, fechas, cubeta y saldo", () => {
    render(
      <div>
        {renderCol("numero", factura)}
        {renderCol("expediente", factura)}
        {renderCol("fecha_emision", factura)}
        {renderCol("fecha_vencimiento", factura)}
        {renderCol("cubeta", factura)}
        {renderCol("saldo", factura)}
      </div>,
    );

    expect(screen.getByText("A-100")).toBeInTheDocument();
    expect(screen.getByText("EXP-42")).toBeInTheDocument();
    expect(screen.getByText("01/09/2026")).toBeInTheDocument();
    expect(screen.getByText("30/09/2026")).toBeInTheDocument();
    expect(screen.getByText("1-30 d")).toBeInTheDocument();
    expect(screen.getByText(/1,250\.50/)).toBeInTheDocument();
  });

  it("muestra guion cuando la factura no tiene expediente", () => {
    render(<div>{renderCol("expediente", { ...factura, expediente: "" })}</div>);
    expect(screen.getByText("-")).toBeInTheDocument();
  });
});
