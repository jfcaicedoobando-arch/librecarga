import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import OportunidadesFiltersBar from "../OportunidadesFiltersBar";
import { FILTROS_DEFAULT, type OportunidadesFiltros } from "../oportunidadesFiltersTypes";

vi.mock("@/features/crm/components/scoring/FiltroLetraSelect", () => ({
  FiltroLetraSelect: () => <div data-testid="filtro-letra" />,
}));

describe("OportunidadesFiltersBar", () => {
  it("actualiza cierreDesde y cierreHasta al capturar fechas", () => {
    const onChangeSpy = vi.fn();
    function Harness() {
      const [filtros, setFiltros] = useState<OportunidadesFiltros>(FILTROS_DEFAULT);
      return (
        <OportunidadesFiltersBar
          etapas={[]}
          vendedores={[]}
          value={filtros}
          onChange={(next) => {
            onChangeSpy(next);
            setFiltros(next);
          }}
        />
      );
    }

    render(<Harness />);
    fireEvent.change(screen.getByLabelText(/Cierre desde/i, { selector: "input" }), { target: { value: "01/11/2026" } });
    expect(onChangeSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ cierreDesde: "2026-11-01" }),
    );

    fireEvent.change(screen.getByLabelText(/Cierre hasta/i, { selector: "input" }), { target: { value: "30/11/2026" } });
    expect(onChangeSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ cierreDesde: "2026-11-01", cierreHasta: "2026-11-30" }),
    );
  });
});
