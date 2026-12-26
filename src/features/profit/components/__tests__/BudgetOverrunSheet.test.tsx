/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { BudgetOverrunSheet } from "../BudgetOverrunSheet";

describe("BudgetOverrunSheet", () => {
  it("BudgetOverrunSheet muestra el badge de cumplimiento para categorías excedidas", () => {
    render(
      <MemoryRouter>
        <BudgetOverrunSheet
          open
          onOpenChange={vi.fn()}
          periodo="2026-10"
          filas={[
            {
              categoria_id: "c1",
              categoria_nombre: "Renta",
              presupuesto_mxn: 1000,
              real_mxn: 1250,
              variacion_mxn: 250,
              cumplimiento_pct: 125,
            },
          ]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("125 %")).toBeInTheDocument();
    expect(screen.getByText("Renta")).toBeInTheDocument();
  });
});
