import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Tabs } from "@/components/ui/tabs";
import { DashboardEjecutivoFacturacion } from "../DashboardEjecutivoFacturacion";
import { BandejaTabs } from "../bandejas/BandejaTabs";

vi.mock("@/features/facturacion/hooks", () => ({
  useHuecoFacturacionCount: () => ({ data: 3, isError: false, isFetching: false, refetch: vi.fn() }),
}));
vi.mock("@/features/facturacion/hooks/useBandejas", () => ({
  useBandejaConteos: () => ({ data: { porTimbrar: 2, porCobrar: 0, vencidas: 0, repPendientes: 0 }, isError: false, isFetching: false, refetch: vi.fn() }),
}));
vi.mock("@/features/facturacion/hooks/useProformasListas", () => ({
  useProformasListasCount: () => ({ data: 1, isError: false, isFetching: false, refetch: vi.fn() }),
}));
vi.mock("@/features/facturacion/hooks/useDashboardEjecutivoFacturacion", () => ({
  useDashboardEjecutivoFacturacion: () => ({
    data: {
      facturado_mes_mxn: 1000,
      cobrado_mes_mxn: 500,
      facturas_sin_tc: 0,
      tendencia: [{ mes: "2026-11", facturado_mxn: 1000, cobrado_mxn: 500 }],
    },
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/features/facturacion/hooks/useCobranza", () => ({
  useCobranzaKpis: () => ({ data: undefined, isError: false, refetch: vi.fn() }),
  useCobranzaFilas: () => ({ data: [] }),
}));

describe("Ronda 7 · DashboardEjecutivoFacturacion y BandejaTabs", () => {
  it("cada indicador operativo dirige a su bandeja", () => {
    const onSelect = vi.fn();
    render(<TooltipProvider><DashboardEjecutivoFacturacion onSelect={onSelect} /></TooltipProvider>);
    for (const name of ["Listas para facturar", "Saldo por cobrar", "Vencido"]) {
      fireEvent.click(screen.getByRole("button", { name }));
    }
    expect(onSelect.mock.calls).toEqual([["proformas-listas"], ["por-cobrar"], ["vencidas"]]);
  });
  it("DashboardEjecutivoFacturacion aplica target móvil y focus ring al summary de tendencia", () => {
    render(<TooltipProvider><DashboardEjecutivoFacturacion /></TooltipProvider>);
    const summary = screen.getByText(/Tendencia · Últimos 6 meses/i);
    expect(summary).toHaveClass("min-h-11", "md:min-h-0", "focus-visible:ring-2");
  });

  it("BandejaTabs usa text-label en los contadores de bandeja", () => {
    render(
      <TooltipProvider>
        <Tabs value="por-timbrar">
          <BandejaTabs activeBandeja="por-timbrar" onSelect={vi.fn()} />
        </Tabs>
      </TooltipProvider>,
    );
    expect(screen.getByText("3")).toHaveClass("text-label");
    expect(screen.getByText("2")).toHaveClass("text-label");
  });
});
