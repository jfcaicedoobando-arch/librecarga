import { cloneElement, type ReactElement } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EjecutivoScoreCard } from "../ejecutivo/EjecutivoScoreCard";
import { EjecutivoAtencionCard } from "../ejecutivo/EjecutivoAtencionCard";
import { AuditoriaTendenciaChart } from "../AuditoriaTendenciaChart";
import { ExplicarHallazgoButton } from "../ExplicarHallazgoButton";
import type { HallazgoAuditoria } from "@/features/auditoria/types";

vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement<{ width?: number; height?: number }> }) =>
      cloneElement(children, { width: 600, height: 240 }),
  };
});

vi.mock("@/features/auditoria/hooks", () => ({
  useAuditoriaSnapshots: () => ({
    data: [
      { fecha: "2026-10-01", score: 80, criticos: 2, total_pendientes: 5 },
      { fecha: "2026-10-02", score: 85, criticos: 1, total_pendientes: 3 },
    ],
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));

vi.mock("@/features/auditoria/hooks/useExplicarHallazgo", () => ({
  useExplicarHallazgo: () => ({
    mutate: vi.fn(),
    isPending: false,
    isError: false,
  }),
}));

const hallazgo: HallazgoAuditoria = {
  embarque_id: "emb-r6",
  expediente: "EXP-R6",
  cliente_nombre: "Cliente R6",
  modo: "Marítimo",
  estado: "En tránsito",
  eta: null,
  regla: "docs_faltantes",
  severidad: "alto",
  detalle: "Falta BL",
  documentos_faltantes: ["BL"],
};

describe("Auditoría Ronda 6 UI tokens", () => {
  it("EjecutivoScoreCard usa text-display para el puntaje de salud operativa", () => {
    render(
      <EjecutivoScoreCard
        score={88}
        scoreEstado="bueno"
        porSeveridad={{ critico: 0, alto: 1, medio: 2 }}
      />,
    );
    expect(screen.getByText("88")).toHaveClass("text-display", "tabular-nums");
    expect(screen.getByRole("progressbar", { name: "Puntaje de salud operativa: 88 de 100" })).toBeInTheDocument();
  });

  it("EjecutivoAtencionCard usa text-section para el símbolo de porcentaje", () => {
    render(
      <EjecutivoAtencionCard
        porcentajeAtendidos={75}
        totalRevisados={3}
        totalPendientes={1}
        edadPromediaPendientesDias={2}
      />,
    );
    expect(screen.getByText("%")).toHaveClass("text-section");
    expect(screen.getByRole("progressbar", { name: "Avance de atención de hallazgos: 75%" })).toBeInTheDocument();
  });

  it("AuditoriaTendenciaChart renderiza la tendencia usando tokens de ejes", () => {
    const { container } = render(<AuditoriaTendenciaChart />);
    expect(screen.getByText("Tendencia 30 días")).toBeInTheDocument();
    expect(container.querySelector(".recharts-line")).not.toBeNull();
  });

  it("ExplicarHallazgoButton limita el ancho del popover con calc(100vw-2rem)", () => {
    render(<ExplicarHallazgoButton hallazgo={hallazgo} />);
    fireEvent.click(screen.getByRole("button", { name: "Explicar con IA" }));
    const popover = screen.getByText("Análisis IA del hallazgo").closest("[data-radix-popper-content-wrapper]")?.firstElementChild;
    expect(popover).toHaveClass("max-w-[calc(100vw-2rem)]");
  });
});
