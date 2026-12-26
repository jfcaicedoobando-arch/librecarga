import { cloneElement, type ReactElement } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import DesempenoOperadoresChart from "../DesempenoOperadoresChart";
import OperacionesTendenciaChart from "../OperacionesTendenciaChart";
import type { ChartRow } from "@/features/operaciones/hooks";

vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement<{ width?: number; height?: number }> }) =>
      cloneElement(children, { width: 360, height: 320 }),
  };
});

describe("Operaciones Ronda 6 charts", () => {
  it("DesempenoOperadoresChart renderiza barras apiladas con tokens compartidos", () => {
    const data: ChartRow[] = [
      { nombre: "Ana", Confirmado: 1, "En Tránsito": 2, Llegada: 1, "En Proceso": 0, Cerrado: 3 },
      { nombre: "Luis", Confirmado: 2, "En Tránsito": 1, Llegada: 0, "En Proceso": 1, Cerrado: 2 },
    ];
    const { container } = render(<DesempenoOperadoresChart data={data} />);
    expect(container.querySelector(".recharts-bar")).not.toBeNull();
    expect(container.querySelector(".recharts-legend-wrapper")).not.toBeNull();
  });

  it("OperacionesTendenciaChart renderiza tendencia mensual con tokens compartidos", () => {
    const data = [
      { mes: "Sep", creadas: 4, llegadas: 3 },
      { mes: "Oct", creadas: 6, llegadas: 5 },
    ];
    const { container } = render(<OperacionesTendenciaChart data={data} />);
    expect(container.querySelector(".recharts-line")).not.toBeNull();
    expect(container.querySelector(".recharts-legend-wrapper")).not.toBeNull();
  });

  it("OperacionesTendenciaChart muestra estado vacío con menos de 2 meses", () => {
    render(<OperacionesTendenciaChart data={[{ mes: "Oct", creadas: 2, llegadas: 1 }]} />);
    expect(screen.getByText("No hay suficientes datos para graficar la tendencia.")).toBeInTheDocument();
  });
});
