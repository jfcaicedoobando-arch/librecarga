import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
import { BandaKPIs } from "../BandaKPIs";
import type { KPIsEjecutivos } from "../../services";
import type { ResumenVsReal } from "@/features/presupuesto/services";

const { drillSheet, budgetSheet } = vi.hoisted(() => ({
  drillSheet: vi.fn(),
  budgetSheet: vi.fn(),
}));
vi.mock("../KpiDrilldownSheet", () => ({
  KpiDrilldownSheet: (props: unknown) => { drillSheet(props); return null; },
}));
vi.mock("@/features/profit/components/BudgetOverrunSheet", () => ({
  BudgetOverrunSheet: (props: unknown) => { budgetSheet(props); return null; },
}));
const kpis: KPIsEjecutivos = { ingresos_mxn: 0, ingresos_delta_pct: null, utilidad_mxn: -6000, utilidad_delta_pct: null,
  margen_pct: 0, margen_delta_puntos: null, saldo_bancos_mxn: 0, cartera_vencida_mxn: 0, cartera_vencida_count: 0,
  cxp_7dias_mxn: 0, cumplimiento_presupuesto_pct: 0, categorias_en_exceso: 0, dso_dias: null, dpo_dias: null, runway_meses: null };
function Ubicacion() {
  const l = useLocation(); const nav = useNavigate();
  return <><output aria-label="ubicacion">{l.pathname}{l.search}</output><button onClick={() => nav(-1)}>Atrás</button><button onClick={() => nav(1)}>Adelante</button></>;
}
describe("Auditoría90 · drilldown del periodo y fuente", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(["Ingresos del periodo", "Utilidad operativa"])("%s conserva septiembre y fuente en el enlace y la historia", (label) => {
    render(<MemoryRouter initialEntries={["/profit/dashboard?mes=2026-09"]}>
      <BandaKPIs kpis={kpis} periodo="2026-09" fuente="facturas" /><Ubicacion />
    </MemoryRouter>);
    fireEvent.click(screen.getByText(label));
    expect(screen.getByLabelText("ubicacion")).toHaveTextContent("/profit/estado-resultados?mes=2026-09&fuente=facturas");
    fireEvent.click(screen.getByText("Atrás"));
    expect(screen.getByLabelText("ubicacion")).toHaveTextContent("/profit/dashboard?mes=2026-09");
    fireEvent.click(screen.getByText("Adelante"));
    expect(screen.getByLabelText("ubicacion")).toHaveTextContent("mes=2026-09&fuente=facturas");
  });

  it("abre los drilldowns de CxP próximos 7 días y excesos de presupuesto", () => {
    const presupuesto: ResumenVsReal = {
      periodo: "2026-09",
      filas: [],
      total_presupuesto_mxn: 1000,
      total_real_mxn: 1200,
      variacion_neta_mxn: 200,
      categorias_en_exceso: 1,
      top_exceso: [],
      gastos_sin_tc_count: 0,
      real_truncado: false,
    };
    render(
      <MemoryRouter>
        <BandaKPIs
          kpis={{ ...kpis, cumplimiento_presupuesto_pct: 120, categorias_en_exceso: 1 }}
          periodo="2026-09"
          fuente="facturas"
          topAcreedores={[]}
          presupuesto={presupuesto}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByText("CxP próx. 7 días"));
    expect(drillSheet).toHaveBeenLastCalledWith(expect.objectContaining({
      open: true,
      title: "CxP próximos 7 días",
    }));

    fireEvent.click(screen.getByText("Cumplim. presupuesto"));
    expect(budgetSheet).toHaveBeenLastCalledWith(expect.objectContaining({
      open: true,
      periodo: "2026-09",
    }));
  });
});
