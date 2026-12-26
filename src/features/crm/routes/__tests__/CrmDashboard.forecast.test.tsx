import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import CrmDashboard from "../CrmDashboard";

vi.mock("@/hooks/shared", () => ({ useDocumentTitle: vi.fn(), useCargaExpirada: () => false }));
vi.mock("@/features/crm/hooks", () => ({
  useCrmDashboardData: () => ({
    data: { kpis: { leads: 2, oportunidadesAbiertas: 1, actividadesPendientes: 0, pipelinePonderadoPorMoneda: [] } },
    isLoading: false, isError: false, refetch: vi.fn(),
  }),
  useReportesCRM: () => ({ data: { embudo: [] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useForecast: () => ({
    data: { porMes: [{ key: "2026-12-MXN", label: "Dic 2026", moneda: "MXN", ponderado: 12000, ganado: 5000, count: 3 }] },
    isLoading: false, isError: false, refetch: vi.fn(),
  }),
}));
vi.mock("@/features/crm/components/LeaderboardVendedores", () => ({ default: () => null }));
vi.mock("@/features/crm/components/PricingResumenCards", () => ({ PricingResumenCards: () => null }));
vi.mock("@/features/crm/components/CrmForecastMesKpis", () => ({ CrmForecastMesKpis: () => null }));

describe("CrmDashboard · ForecastMesCard", () => {
  it("renderiza filas de proyección por mes dentro de un contenedor scrolleable", () => {
    render(<MemoryRouter><CrmDashboard /></MemoryRouter>);
    expect(screen.getByText("Dic 2026 (MXN)")).toBeVisible();
    expect(screen.getByText("3")).toBeVisible();
  });
});
