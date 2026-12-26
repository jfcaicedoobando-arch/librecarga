import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { ProfitTooltipContent } from "../statusCards/ArribosCardTooltips";
import { CierreAdminBlock } from "../../finance/components/CierreAdminBlock";
import type { ArribosEsteMes } from "../statusCards/ArribosCard";

vi.mock("@/features/dashboard/components/EmbarquesPendientesAdminCard", () => ({
  EmbarquesPendientesAdminCard: () => <div>Pendientes admin mock</div>,
}));

const arribosData: ArribosEsteMes = {
  total: 2,
  yaLlegaron: 1,
  enCamino: 1,
  profitUSD: 0,
  ventaMXN: 5000,
  costoMXN: 3000,
  profitMXN: 2000,
  ventaMxnFromUsd: 0,
  costoMxnFromUsd: 0,
  ventaMxnFromEur: 0,
  costoMxnFromEur: 0,
  ventaMxnNative: 5000,
  costoMxnNative: 3000,
  gastosOperativosMXN: 1000,
};

describe("Dashboard Ronda 6 typography tokens", () => {
  it("ProfitTooltipContent usa text-card-title para la utilidad proyectada", () => {
    render(<ProfitTooltipContent data={arribosData} />);
    const utilidad = screen.getByText("MXN 2,000.00");
    expect(utilidad).toHaveClass("text-card-title", "font-bold", "tabular-nums");
  });

  it("CierreAdminBlock usa text-card-title en los tiles de hueco de facturación", () => {
    render(
      <MemoryRouter>
        <CierreAdminBlock huecoTotal={4} huecoUsd={1000} huecoMxn={20000} loading={false} />
      </MemoryRouter>,
    );
    expect(screen.getByText("4")).toHaveClass("text-card-title", "font-semibold", "tabular-nums");
  });
});
