// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { TabCostos } from "../TabCostos";
import { PasoSeleccionConceptos } from "../proforma/PasoSeleccionConceptos";
import type { Tables } from "@/types/db";

vi.mock("@/hooks/shared/usePermissions", () => ({
  usePermissions: () => ({ canViewFinancials: false, canEditCostosEmbarque: false }),
}));
vi.mock("@/features/embarques/hooks", () => ({
  useContenedoresEmbarque: () => ({ data: [] }),
}));
vi.mock("@/features/embarques/hooks/useReconciliacionEmbarque", () => ({
  useReconciliacionEmbarque: () => ({ data: [], isLoading: false }),
}));
vi.mock("../costos/ConceptosCostoCard", () => ({
  ConceptosCostoCard: () => <div data-testid="conceptos-costo-card" />,
}));
vi.mock("../costos/AnticiposEmbarqueCard", () => ({
  AnticiposEmbarqueCard: () => <div data-testid="anticipos-card" />,
}));

describe("RBAC UI — TabCostos y PasoSeleccionConceptos", () => {
  it("TabCostos oculta Utilidad y Margen estimados cuando canViewMargin es false", () => {
    render(
      <MemoryRouter>
        <TabCostos
          conceptosCosto={[]}
          totalVenta={10000}
          totalCosto={7000}
          utilidad={3000}
          margen={30}
          canViewMargin={false}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("Venta presupuestada")).toBeInTheDocument();
    expect(screen.getByText("Costo presupuestado")).toBeInTheDocument();
    expect(screen.queryByText("Utilidad estimada")).toBeNull();
    expect(screen.queryByText("Margen estimado")).toBeNull();
  });

  it("PasoSeleccionConceptos oculta el botón Editar conceptos de venta cuando canEditConceptos es false", () => {
    const concepto = {
      id: "cv-1",
      concepto: "Flete",
      monto: 100,
      moneda: "USD",
      cantidad: 1,
      precio_unitario: 100,
      tratamiento_iva: null,
      aplica_iva: null,
      contenedor_id: null,
    } as unknown as Tables<"conceptos_venta">;

    render(
      <PasoSeleccionConceptos
        conceptosPendientes={[concepto]}
        conceptosVisibles={[concepto]}
        contenedores={[]}
        filtroContenedor="todos"
        onFiltroContenedorChange={vi.fn()}
        seleccionados={new Set(["cv-1"])}
        totales={{ subtotal_usd: 100, iva_usd: 0, total_usd: 100, subtotal_mxn: 0, iva_mxn: 0, total_mxn: 0 }}
        tasaIva={0.16}
        notas=""
        onToggle={vi.fn()}
        onToggleAll={vi.fn()}
        onNotasChange={vi.fn()}
        pendientesIva={[concepto]}
        onEditarConceptos={vi.fn()}
        canEditConceptos={false}
      />,
    );
    expect(screen.queryByRole("button", { name: /Editar conceptos de venta/i })).toBeNull();
    expect(screen.getByText(/Solicita a Operaciones\/Admin o Ventas definir el tratamiento fiscal/i)).toBeInTheDocument();
  });
});
