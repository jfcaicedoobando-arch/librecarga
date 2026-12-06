import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { CosteoTarifaRecargo, TopTarifaRow } from "@/features/costeo/types";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import { fetchTopTarifas } from "../topTarifas";
import { fetchTarifaVinculada } from "@/features/cotizacion/services/tarifaVinculada";
import { CostoTotalBlock, PreciosBase } from "@/features/costeo/components/TarifaResultCardParts";
import { TarifaVinculadaResumen } from "@/features/cotizacion/components/TarifaVinculadaResumen";

const baseRow = (overrides: Partial<TopTarifaRow> = {}): TopTarifaRow => ({
  id: "t-1",
  organization_id: "org-1",
  agente_id: "ag-1",
  agente_nombre: "Agente A",
  dias_credito: 30,
  naviera_id: "nav-1",
  naviera_nombre: "Naviera A",
  ruta_id: "ru-1",
  puerto_origen_id: "po-1",
  puerto_destino_id: "pd-1",
  puerto_origen_nombre: "SHA",
  puerto_destino_nombre: "MZT",
  puerto_origen_code: "CNSHA",
  puerto_origen_country: "China",
  puerto_destino_code: "MXZLO",
  puerto_destino_country: "México",
  tipo_contenedor_id: "tc-1",
  tipo_contenedor_nombre: "40' HC",
  moneda: "USD",
  flete_base: 1000,
  recargos_total: 0,
  total_comparable: 1000,
  dias_libres_demoras: 14,
  transit_time_dias: 25,
  vigente_desde: "2026-01-01",
  vigente_hasta: "2026-12-31",
  estado: "vigente",
  naviera_condicion_id: null,
  naviera_tiene_carta_garantia: false,
  naviera_carta_garantia_vigente_hasta: null,
  naviera_carta_garantia_activa: false,
  naviera_dias_libres_default: null,
  naviera_demora_dia_6: null,
  dias_libres_almacenaje_lcl: null,
  frecuencia_resuelta: null,
  naviera_frecuencia: null,
  tarifa_frecuencia_override: null,
  ...overrides,
});

beforeEach(() => {
  mock.resetResults();
});

describe("P0 #1 · normalización de recargos USD + MXN en topTarifas y tarifaVinculada", () => {
  it("hidrata recargos, normaliza MXN a USD con TC DOF y reordena el Top 3", async () => {
    // RPC devuelve t-1 primero porque su recargo crudo era menor o sin normalizar,
    // pero t-1 tiene 20,000 MXN (1,000 USD @ 20) y t-2 tiene 200 USD.
    mock.setRpcResult("get_top_tarifas", {
      data: [
        baseRow({ id: "t-1", agente_nombre: "Agente Caro MXN", flete_base: 1000, total_comparable: 1000 }),
        baseRow({ id: "t-2", agente_nombre: "Agente Barato USD", flete_base: 1000, total_comparable: 1000 }),
      ],
      error: null,
    });
    mock.setTableResultOnce("costeo_tarifa_recargos", {
      data: [
        { id: "r-1", tarifa_id: "t-1", concepto: "Desconsolidación", lado: "destino", monto: 20000, moneda: "MXN", incluido_en_total: true },
      ] as CosteoTarifaRecargo[],
      error: null,
    });
    mock.setTableResultOnce("costeo_tarifa_recargos", {
      data: [
        { id: "r-2", tarifa_id: "t-2", concepto: "BAF", lado: "origen", monto: 200, moneda: "USD", incluido_en_total: true },
      ] as CosteoTarifaRecargo[],
      error: null,
    });
    mock.setTableResult("tipos_cambio_dof", {
      data: [{ id: "dof-1", fecha: "2026-12-01", usd_mxn: 20, eur_mxn: 22 }],
      error: null,
    });

    const top = await fetchTopTarifas({
      puertoOrigenId: "po-1",
      puertoDestinoId: "pd-1",
      tipoContenedorId: "tc-1",
    });

    expect(top.map((t) => t.id)).toEqual(["t-2", "t-1"]);
    expect(top[0].total_comparable).toBe(1200);
    expect(top[1].recargos_total).toBe(1000);
    expect(top[1].total_comparable).toBe(2000);
    expect(top[1].fx_incompleto).toBe(false);
  });

  it("marca fx_incompleto cuando falta TC DOF para recargos en otra moneda", async () => {
    mock.setRpcResult("get_top_tarifas", {
      data: [baseRow({ id: "t-1", flete_base: 1000 })],
      error: null,
    });
    mock.setTableResult("costeo_tarifa_recargos", {
      data: [
        { id: "r-1", tarifa_id: "t-1", concepto: "Maniobras", lado: "destino", monto: 5000, moneda: "MXN", incluido_en_total: true },
      ] as CosteoTarifaRecargo[],
      error: null,
    });
    mock.setTableResult("tipos_cambio_dof", { data: [], error: null });

    const [row] = await fetchTopTarifas({
      puertoOrigenId: "po-1",
      puertoDestinoId: "pd-1",
      tipoContenedorId: "tc-1",
    });

    expect(row.fx_incompleto).toBe(true);
    expect(row.recargos_total).toBe(0);
    expect(row.total_comparable).toBe(1000);
  });

  it("fetchTarifaVinculada hidrata recargos y normaliza con TC DOF", async () => {
    mock.setTableResult("costeo_tarifas_vigentes_v", {
      data: baseRow({ id: "t-vinc", flete_base: 1500 }),
      error: null,
    });
    mock.setTableResult("costeo_tarifa_recargos", {
      data: [
        { id: "r-1", tarifa_id: "t-vinc", concepto: "THC", lado: "origen", monto: 100, moneda: "USD", incluido_en_total: true },
        { id: "r-2", tarifa_id: "t-vinc", concepto: "Revalidación", lado: "destino", monto: 2000, moneda: "MXN", incluido_en_total: true },
      ] as CosteoTarifaRecargo[],
      error: null,
    });
    mock.setTableResult("tipos_cambio_dof", {
      data: [{ id: "dof-1", fecha: "2026-12-01", usd_mxn: 20, eur_mxn: 22 }],
      error: null,
    });

    const row = await fetchTarifaVinculada("t-vinc");
    expect(row).not.toBeNull();
    expect(row!.recargos_total).toBe(200);
    expect(row!.total_comparable).toBe(1700);
    expect(row!.fx_incompleto).toBe(false);
  });

  it("muestra desglose por moneda y badge TC pendiente en los componentes UI", () => {
    const tarifa = baseRow({
      flete_base: 1000,
      recargos_total: 100,
      total_comparable: 1100,
      fx_incompleto: true,
      recargos: [
        { id: "r-1", tarifa_id: "t-1", concepto: "THC", lado: "origen", monto: 100, moneda: "USD", incluido_en_total: true },
        { id: "r-2", tarifa_id: "t-1", concepto: "Locales", lado: "destino", monto: 2000, moneda: "MXN", incluido_en_total: true },
      ],
    });

    render(
      <TooltipProvider>
        <PreciosBase row={tarifa} />
        <CostoTotalBlock row={tarifa} esGanador={false} delta={0} />
        <TarifaVinculadaResumen
          tarifa={tarifa}
          vencidaAntesDeValidez={false}
          tipoMismatch={false}
          sinCatalogoParaValidar={false}
          onCambiar={() => {}}
          onQuitar={() => {}}
        />
      </TooltipProvider>,
    );

    expect(screen.getAllByText(/USD 100\.00/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/MXN 2,000\.00/).length).toBeGreaterThan(0);
    expect(screen.getByText(/TC pendiente \(recargos sin convertir\)/i)).toBeInTheDocument();
    expect(screen.getByText("TC pendiente")).toBeInTheDocument();
  });
});
