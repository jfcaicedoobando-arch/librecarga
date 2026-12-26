import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { VsRealMobileList } from "../VsRealMobileList";
import type { FilaVsReal } from "@/features/presupuesto/services";

const base: FilaVsReal = {
  categoria_id: "c1",
  categoria_nombre: "Nómina",
  presupuesto_mxn: 1000,
  real_mxn: 800,
  variacion_mxn: -200,
  cumplimiento_pct: 80,
};

describe("VsRealMobileList", () => {
  it("muestra estado vacío distinto según soloExcesos", () => {
    const { rerender } = render(<VsRealMobileList filas={[]} soloExcesos={false} />);
    expect(screen.getByText("No hay categorías de presupuesto capturadas para este periodo.")).toBeInTheDocument();

    rerender(<VsRealMobileList filas={[]} soloExcesos />);
    expect(screen.getByText("No hay categorías con más del 110% ni gasto positivo sin presupuesto este mes.")).toBeInTheDocument();
  });

  it("renderiza fila normal, exceso y gasto sin presupuesto", () => {
    const exceso: FilaVsReal = {
      categoria_id: "c2",
      categoria_nombre: "Marketing",
      presupuesto_mxn: 1000,
      real_mxn: 1250,
      variacion_mxn: 250,
      cumplimiento_pct: 125,
    };
    const sinPresup: FilaVsReal = {
      categoria_id: "c3",
      categoria_nombre: "Contingencias",
      presupuesto_mxn: 0,
      presupuesto_capturado: false,
      real_mxn: 300,
      variacion_mxn: 300,
      cumplimiento_pct: 0,
    };

    render(<VsRealMobileList filas={[base, exceso, sinPresup]} soloExcesos={false} />);
    expect(screen.getByText("Nómina")).toBeInTheDocument();
    expect(screen.getByText("80.0 %")).toBeInTheDocument();
    expect(screen.getByText("Marketing")).toBeInTheDocument();
    expect(screen.getByText("125.0 %")).toBeInTheDocument();
    expect(screen.getByText("Excede")).toBeInTheDocument();
    expect(screen.getByText("Contingencias")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.getByText("Gasto sin captura de presupuesto")).toBeInTheDocument();
  });
});
