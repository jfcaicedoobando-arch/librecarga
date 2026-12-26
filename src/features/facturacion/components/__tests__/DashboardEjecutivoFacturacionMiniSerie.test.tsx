import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MiniSerie } from "../DashboardEjecutivoFacturacionMiniSerie";

describe("DashboardEjecutivoFacturacionMiniSerie", () => {
  it("MiniSerie renderiza barras enfocables por teclado con etiqueta accesible y escala minima text-label", () => {
    render(
      <TooltipProvider>
        <MiniSerie
          titulo="Facturado"
          data={[1000, 2500]}
          meses={["Enero", "Febrero"]}
          colorClass="bg-accent"
        />
      </TooltipProvider>,
    );
    const barras = screen.getAllByRole("button");
    expect(barras).toHaveLength(2);
    expect(barras[0]).toHaveAccessibleName(/Enero: MXN 1,000\.00/);
    expect(barras[1]).toHaveAccessibleName(/Febrero: MXN 2,500\.00/);
    expect(screen.getByText("Facturado")).toHaveClass("text-label");
    expect(screen.getByText("E")).toHaveClass("text-label");
  });

  it("MiniSerie muestra estado vacio con text-label cuando no hay datos", () => {
    render(
      <TooltipProvider>
        <MiniSerie titulo="Cobrado" data={[0, 0]} meses={["Enero", "Febrero"]} colorClass="bg-success" />
      </TooltipProvider>,
    );
    expect(screen.getByText("Sin datos")).toHaveClass("text-label");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
