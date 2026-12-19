import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AuditoriaHallazgosTab } from "../AuditoriaHallazgosTab";
import type { useAuditoriaPageController } from "@/features/auditoria/hooks";
import type { HallazgoAuditoria } from "@/features/auditoria/types";

const capturedProps = vi.hoisted(() => ({ hallazgos: [] as HallazgoAuditoria[] }));

vi.mock("@/features/auditoria/components/AuditoriaKpis", () => ({
  AuditoriaKpis: () => <div data-testid="kpis" />,
}));
vi.mock("@/features/auditoria/components/HallazgosTablaPaginada", () => ({
  HallazgosTablaPaginada: ({ hallazgos }: { hallazgos: HallazgoAuditoria[] }) => {
    capturedProps.hallazgos = hallazgos;
    return <div data-testid="tabla-count">{hallazgos.length}</div>;
  },
}));

const h1: HallazgoAuditoria = {
  embarque_id: "e1",
  expediente: "EXP-1",
  cliente_nombre: "A",
  modo: "Marítimo",
  estado: "En tránsito",
  eta: null,
  regla: "docs_faltantes",
  severidad: "alto",
  detalle: "d1",
  documentos_faltantes: [],
};

describe("AuditoriaHallazgosTab banner y dataset de tabla", () => {
  it("muestra banner con ocultosCount (snooze incluido) y pasa hallazgosParaTabla", () => {
    const controller = {
      isLoading: false,
      data: { total_hallazgos: 2 },
      kpiSeveridad: { critico: 0, alto: 1, medio: 0 },
      revisadosCount: 0,
      snoozedCount: 1,
      ocultosCount: 1,
      mostrarRevisados: false,
      setMostrarRevisados: vi.fn(),
      filtroModo: "todos",
      setFiltroModo: vi.fn(),
      modos: ["Marítimo"],
      hallazgosFiltrados: [h1],
      hallazgosParaTabla: [h1, { ...h1, embarque_id: "e2" }],
    } as unknown as ReturnType<typeof useAuditoriaPageController>;

    render(<AuditoriaHallazgosTab c={controller} drillFilters={{}} tablaKey={1} />);
    expect(screen.getByText(/revisado o pospuesto oculto/i)).toBeInTheDocument();
    expect(screen.getByTestId("tabla-count")).toHaveTextContent("2");
    expect(capturedProps.hallazgos).toHaveLength(2);
  });
});
