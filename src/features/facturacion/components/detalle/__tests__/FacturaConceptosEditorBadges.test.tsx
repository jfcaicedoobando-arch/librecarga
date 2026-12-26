import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { IvaBadge, RetBadges } from "../FacturaConceptosEditorBadges";

describe("FacturaConceptosEditorBadges", () => {
  it("RetBadges formatea porcentajes ISR e IVA con formatPercent es-MX y text-label", () => {
    render(<RetBadges isr={0.1} iva={0.04} />);
    const isrBadge = screen.getByText("ISR 10 %");
    const ivaBadge = screen.getByText("IVA 4 %");
    expect(isrBadge).toHaveClass("text-label", "tabular-nums");
    expect(ivaBadge).toHaveClass("text-label", "tabular-nums");
  });

  it("RetBadges muestra dos decimales para tasas distintas y guion cuando ambas son cero", () => {
    const { rerender } = render(<RetBadges isr={0.0125} iva={0.1067} />);
    expect(screen.getByText("ISR 1.25 %")).toBeInTheDocument();
    expect(screen.getByText("IVA 10.67 %")).toBeInTheDocument();
    rerender(<RetBadges isr={0} iva={0} />);
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("IvaBadge muestra Por confirmar y tasa correspondiente", () => {
    const { rerender } = render(<IvaBadge tipo={null} />);
    expect(screen.getByText("Por confirmar")).toBeInTheDocument();
    rerender(<IvaBadge tipo="gravado_16" />);
    expect(screen.getByText("16%")).toBeInTheDocument();
  });
});
