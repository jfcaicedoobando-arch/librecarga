import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { resumirAgingPorMoneda } from "../domain/carteraAging";
import { CobranzaBlock } from "../components/CobranzaBlock";
import { HoyKpiRow } from "../components/HoyKpiRow";
import { PagosCajaBlock } from "../components/PagosCajaBlock";
import { kpisCobranzaSchema } from "@/features/facturacion/services/cobranzaWire";
import type { ResumenTesoreria } from "@/features/tesoreria/domain";

describe("FinanceDashboard EUR & currency-separated aging", () => {
  it("kpisCobranzaSchema accepts optional total_eur and vencido_eur defaulting to 0", () => {
    const parsed = kpisCobranzaSchema.parse({
      total_mxn: 100,
      total_usd: 50,
      vencido_mxn: 20,
      vencido_usd: 10,
      por_vencer_7d_mxn: 0,
      por_vencer_7d_usd: 0,
      facturas_vencidas: 1,
      facturas_con_saldo: 2,
    });
    expect(parsed.total_eur).toBe(0);
    expect(parsed.vencido_eur).toBe(0);
  });

  it("resumirAgingPorMoneda separates MXN, USD and EUR without merging into MXN", () => {
    const res = resumirAgingPorMoneda([
      { saldo: 1000, moneda: "MXN", dias_vencido: 10 },
      { saldo: 200, moneda: "USD", tipo_cambio: 20, dias_vencido: 45 },
      { saldo: 300, moneda: "EUR", tipo_cambio: 22, dias_vencido: 95 },
    ]);
    expect(res.tieneVencido).toBe(true);
    expect(res.monedas.map((m) => m.moneda)).toEqual(["MXN", "USD", "EUR"]);
    expect(res.monedas[0].totalVencido).toBe(1000);
    expect(res.monedas[1].totalVencido).toBe(200);
    expect(res.monedas[2].totalVencido).toBe(300);
  });

  it("resumirAgingPorMoneda keeps currencies outside MXN/USD/EUR under their own ISO code", () => {
    const res = resumirAgingPorMoneda([
      { saldo: 1000, moneda: "MXN", dias_vencido: 10 },
      { saldo: 250, moneda: "cad", dias_vencido: 20 },
      { saldo: 400, moneda: "GBP", dias_vencido: 65 },
    ]);
    expect(res.tieneVencido).toBe(true);
    expect(res.monedas.map((m) => m.moneda)).toEqual(["MXN", "CAD", "GBP"]);
    expect(res.monedas[0].totalVencido).toBe(1000);
    expect(res.monedas[1].totalVencido).toBe(250);
    expect(res.monedas[2].totalVencido).toBe(400);
  });

  it("CobranzaBlock renders separate currency sections", () => {
    const aging = resumirAgingPorMoneda([
      { saldo: 500, moneda: "MXN", dias_vencido: 5 },
      { saldo: 100, moneda: "USD", dias_vencido: 35 },
    ]);
    render(
      <MemoryRouter>
        <CobranzaBlock aging={aging} facturasVencidas={[]} loading={false} />
      </MemoryRouter>,
    );
    expect(screen.getByText("MXN")).toBeInTheDocument();
    expect(screen.getByText("USD")).toBeInTheDocument();
  });

  it("HoyKpiRow & PagosCajaBlock display EUR sublabels", () => {
    render(
      <MemoryRouter>
        <HoyKpiRow
          porFacturar={0}
          porPagarMxn={1000}
          porPagarUsd={100}
          porPagarEur={250}
          vencidoMxn={500}
          vencidoUsd={50}
          vencidoEur={75}
          porCapturar={0}
          loading={false}
        />
        <PagosCajaBlock
          tesoreria={{
            cuentas: [
              { id: "1", nombre: "B1", moneda: "MXN", saldo: 1000 },
              { id: "2", nombre: "B2", moneda: "EUR", saldo: 400 },
            ],
            flujo: {
              por_cobrar_mxn: 100,
              por_cobrar_usd: 0,
              por_cobrar_eur: 150,
              por_pagar_mxn: 50,
              por_pagar_usd: 0,
              por_pagar_eur: 80,
              flujo_neto_mxn: 50,
              flujo_neto_usd: 0,
              flujo_neto_eur: 70,
            },
          } as unknown as ResumenTesoreria}
          cxpPorPagar={[]}
          loading={false}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText(/250\.00/)).toBeInTheDocument();
    expect(screen.getByText(/75\.00/)).toBeInTheDocument();
    expect(screen.getByText(/400\.00/)).toBeInTheDocument();
    expect(screen.getByText(/150\.00/)).toBeInTheDocument();
    expect(screen.getByText(/80\.00/)).toBeInTheDocument();
  });
});
