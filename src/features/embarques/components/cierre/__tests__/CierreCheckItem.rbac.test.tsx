import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { CierreCheckItem } from "../CierreCheckItem";

describe("CierreCheckItem · gating de P&L y Comisiones", () => {
  it("oculta el detalle real de P&L y el enlace Ver P&L cuando mostrarTabsFinancieras es false", () => {
    render(
      <MemoryRouter>
        <ul>
          <CierreCheckItem
            regla="margen_minimo"
            ok={false}
            detalle={{ margen_actual: 4.5, margen_minimo: 10 }}
            embarqueId="emb-1"
            mostrarTabsFinancieras={false}
          />
          <CierreCheckItem
            regla="pnl_margen_minimo"
            ok={false}
            detalle={{ utilidad: 1200, margen_pct: 5 }}
            embarqueId="emb-1"
            mostrarTabsFinancieras={false}
          />
        </ul>
      </MemoryRouter>,
    );
    expect(screen.queryByText("Ver P&L")).not.toBeInTheDocument();
    expect(screen.queryByText(/4\.5|10%|1,200|1200/)).not.toBeInTheDocument();
  });

  it("muestra el enlace Ver P&L cuando mostrarTabsFinancieras es true", () => {
    render(
      <MemoryRouter>
        <ul>
          <CierreCheckItem
            regla="margen_minimo"
            ok={false}
            detalle={{ margen_actual: 4.5, margen_minimo: 10 }}
            embarqueId="emb-1"
            mostrarTabsFinancieras
          />
        </ul>
      </MemoryRouter>,
    );
    expect(screen.getByText("Ver P&L")).toBeInTheDocument();
  });

  it("suprime el enlace Ir a Comisiones cuando canVerComisiones es false", () => {
    render(
      <MemoryRouter>
        <ul>
          <CierreCheckItem
            regla="comision_calculada"
            ok={false}
            embarqueId="emb-1"
            expediente="EXP-1"
            canVerComisiones={false}
          />
          <CierreCheckItem
            regla="comisiones_definitivas"
            ok={false}
            embarqueId="emb-1"
            expediente="EXP-1"
            canVerComisiones={false}
          />
        </ul>
      </MemoryRouter>,
    );
    expect(screen.queryByText("Ir a Comisiones")).not.toBeInTheDocument();
  });
});
