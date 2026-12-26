import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { TarifaFila, type FilaTarifa } from "../TarifaFila";
import { TarifaQuickApprovalButtons } from "../TarifaQuickApprovalButtons";

vi.mock("@/features/costeo/components/TarifaRowActions", () => ({
  TarifaRowActions: () => null,
}));

const BASE_TARIFA: FilaTarifa = {
  id: "tar-1",
  agente_nombre: "Agente Alfa",
  naviera_nombre: "MSC",
  flete_base: 1000,
  recargos_total: 200,
  total_comparable: 1200,
  vigente_desde: "2026-01-01",
  vigente_hasta: "2026-12-31",
  estado: "borrador",
};

describe("Ronda 6 · cobertura costeo", () => {
  it("TarifaFila usa text-card-title y resalta la mejor tarifa con text-success", () => {
    const noop = () => {};
    const { rerender } = render(
      <TooltipProvider>
        <TarifaFila
          t={BASE_TARIFA}
          esMejor
          mejorTotal={1200}
          onEditar={noop}
          onDuplicar={noop}
          onEliminar={noop}
          onAprobar={noop}
          onRechazar={noop}
          onReactivar={noop}
          pending={false}
        />
      </TooltipProvider>,
    );
    const totalMejor = screen.getByText("USD 1,200.00").closest("div");
    expect(totalMejor).toHaveClass("text-card-title", "text-success");

    rerender(
      <TooltipProvider>
        <TarifaFila
          t={BASE_TARIFA}
          esMejor={false}
          mejorTotal={1000}
          onEditar={noop}
          onDuplicar={noop}
          onEliminar={noop}
          onAprobar={noop}
          onRechazar={noop}
          onReactivar={noop}
          pending={false}
        />
      </TooltipProvider>,
    );
    const totalNormal = screen.getByText("USD 1,200.00").closest("div");
    expect(totalNormal).toHaveClass("text-card-title");
    expect(totalNormal).not.toHaveClass("text-success");
  });

  it("TarifaQuickApprovalButtons variante table expone tabIndex solo cuando disabled=true", () => {
    const noop = () => {};
    const { rerender } = render(
      <TooltipProvider>
        <TarifaQuickApprovalButtons variant="table" onAprobar={noop} onRechazar={noop} disabled />
      </TooltipProvider>,
    );
    const aprobarBtn = screen.getByRole("button", { name: "Aprobar tarifa" });
    const rechazarBtn = screen.getByRole("button", { name: "Rechazar tarifa" });
    expect(aprobarBtn.parentElement).toHaveAttribute("tabindex", "0");
    expect(rechazarBtn.parentElement).toHaveAttribute("tabindex", "0");
    expect(aprobarBtn).toHaveClass("min-h-11", "min-w-11");

    rerender(
      <TooltipProvider>
        <TarifaQuickApprovalButtons variant="table" onAprobar={noop} onRechazar={noop} disabled={false} />
      </TooltipProvider>,
    );
    expect(screen.getByRole("button", { name: "Aprobar tarifa" }).parentElement).not.toHaveAttribute("tabindex");
    expect(screen.getByRole("button", { name: "Rechazar tarifa" }).parentElement).not.toHaveAttribute("tabindex");
  });
});
