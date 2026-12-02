import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { ProyeccionCierreSection } from "../ProyeccionCierreSection";

describe("ProyeccionCierreSection", () => {
  it("no duplica prefijos de moneda USDUSD ni MXNMXN", () => {
    const { container } = render(
      <ProyeccionCierreSection
        mesLabel="Diciembre 2026"
        k={{
          facturados: 2,
          totalExpedientes: 5,
          avancePct: 40,
          ventaFacturadaUsd: 1200,
          ventaFacturadaMxn: 24000,
          pendientes: 3,
          ventaPendienteUsd: 3100,
          ventaPendienteMxn: 4060,
          ventaProyUsd: 4300,
          ventaProyMxn: 28060,
          costoTotalMxn: 15000,
          margenProyPct: 46.5,
          profitProyMxn: 13060,
        }}
      />,
    );
    expect(container.textContent).not.toMatch(/USD\s*USD/i);
    expect(container.textContent).not.toMatch(/MXN\s*MXN/i);
    expect(screen.getByText("1,200.00")).toBeInTheDocument();
    expect(screen.getByText("24,000.00")).toBeInTheDocument();
  });
});
