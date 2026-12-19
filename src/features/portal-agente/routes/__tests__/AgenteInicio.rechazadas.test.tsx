import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import AgenteInicio from "../AgenteInicio";

vi.mock("@/features/portal-agente/hooks", () => ({
  useAgenteContext: () => ({ data: { agenteNombre: "Agente Demo" } }),
  useAgenteTarifas: () => ({
    isLoading: false,
    isError: false,
    data: [
      {
        id: "t-air",
        modo: "Aéreo",
        estado_aprobacion: "rechazada",
        aeropuerto_origen: "PVG",
        aeropuerto_destino: "MEX",
        puerto_origen_nombre: "",
        puerto_destino_nombre: "",
        motivo_rechazo: "Vigencia corta",
        vigente_hasta: "2099-01-01",
      },
      {
        id: "t-land",
        modo: "Terrestre",
        estado_aprobacion: "rechazada",
        origen_ciudad: "Laredo",
        destino_ciudad: "Monterrey",
        puerto_origen_nombre: "",
        puerto_destino_nombre: "",
        motivo_rechazo: "Falta tarifa base",
        vigente_hasta: "2099-01-01",
      },
    ],
  }),
}));

vi.mock("@/features/portal-agente/hooks/useAgentePortal", () => ({
  useAgenteActivos: () => ({ data: 2, isLoading: false, isError: false }),
}));

vi.mock("@/hooks/shared", () => ({
  useDocumentTitle: vi.fn(),
}));

describe("AgenteInicio tarifas rechazadas", () => {
  it("renderiza etiquetaRutaTarifa para modos aéreo y terrestre", () => {
    render(
      <MemoryRouter>
        <AgenteInicio />
      </MemoryRouter>,
    );
    expect(screen.getByText("PVG → MEX")).toBeInTheDocument();
    expect(screen.getByText("Laredo → Monterrey")).toBeInTheDocument();
  });
});
