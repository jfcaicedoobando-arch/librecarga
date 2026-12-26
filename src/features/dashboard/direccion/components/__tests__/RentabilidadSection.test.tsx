/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RentabilidadSection } from "../RentabilidadSection";

vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div style={{ width: 600, height: 240 }}>{children}</div>
    ),
  };
});

describe("RentabilidadSection", () => {
  it("RentabilidadSection renderiza la serie de margen 6m y barras por modo", () => {
    render(
      <RentabilidadSection
        margen6m={[
          { mes: "2026-09", margen_pct: 12.4, utilidad_mxn: 12000 },
          { mes: "2026-10", margen_pct: 15.8, utilidad_mxn: 18000 },
        ]}
        porModo={[
          { modo: "Marítimo", margen_pct: 18.2, venta_mxn: 100000 },
          { modo: "Aéreo", margen_pct: 0, venta_mxn: 0 },
        ]}
      />,
    );
    expect(screen.getByRole("img", { name: /Gráfica de margen bruto/ })).toBeInTheDocument();
    expect(screen.getByText("Marítimo")).toBeInTheDocument();
    expect(screen.getByText("Sin operaciones en el mes")).toBeInTheDocument();
  });
});
