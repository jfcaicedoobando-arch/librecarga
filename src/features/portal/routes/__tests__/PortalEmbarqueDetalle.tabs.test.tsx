import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import PortalEmbarqueDetalle from "../PortalEmbarqueDetalle";

vi.mock("@/features/embarques/hooks", () => ({
  usePortalEmbarqueDetalleController: () => ({
    embarque: {
      id: "e1",
      expediente: "EXP-100",
      tipo: "Importación",
      modo: "Marítimo",
      incoterm: "FOB",
      estado: "En Tránsito",
      etd: "2026-12-01",
      eta: "2026-12-20",
      origen: "CNSHA",
      destino: "MXZLO",
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    eventos: [],
    eventosError: false,
    eventosLoading: false,
    refetchEventos: vi.fn(),
    documentos: [{ id: "d1" }, { id: "d2" }],
    documentosError: false,
    documentosLoading: false,
    refetchDocumentos: vi.fn(),
    estadoVisual: "En Tránsito",
    currentStepIndex: 1,
    diasParaEta: 5,
    docsValidados: 1,
    docsTotal: 2,
    progressSteps: [],
  }),
}));

vi.mock("@/features/portal/components/PortalEmbarqueTimeline", () => ({
  PortalEmbarqueTimeline: () => <div>Timeline vista</div>,
}));
vi.mock("@/features/portal/components/PortalEmbarqueDocumentos", () => ({
  PortalEmbarqueDocumentos: () => <div>Documentos vista</div>,
}));
vi.mock("@/features/portal/components/embarqueDetalle/PortalEmbarqueResumenTab", () => ({
  PortalEmbarqueResumenTab: () => <div>Resumen vista</div>,
}));
vi.mock("@/features/portal/components/embarqueDetalle/PortalEmbarqueStepper", () => ({
  PortalEmbarqueStepper: () => <div>Stepper vista</div>,
}));

describe("PortalEmbarqueDetalle", () => {
  it("PortalEmbarqueDetalle usa ScrollableTabsList y DetailTabLabel sin contador fraccionario", () => {
    render(
      <MemoryRouter initialEntries={["/portal/embarques/e1"]}>
        <Routes>
          <Route path="/portal/embarques/:id" element={<PortalEmbarqueDetalle />} />
        </Routes>
      </MemoryRouter>,
    );
    const docsTab = screen.getByRole("tab", { name: /Documentos/ });
    expect(docsTab).toHaveTextContent("2");
    expect(docsTab).not.toHaveTextContent("1/2");
    expect(screen.queryByText("1/2")).not.toBeInTheDocument();
    fireEvent.mouseDown(docsTab);
    fireEvent.click(docsTab);
    expect(screen.getByText("Documentos vista")).toBeVisible();
  });
});
