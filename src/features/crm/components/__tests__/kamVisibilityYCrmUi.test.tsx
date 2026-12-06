import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { AppRole } from "@/lib/access/roleRouteMatrix";

const mockRole = vi.hoisted(() => ({ current: "vendedor" as AppRole }));
const mockCotizaciones = vi.hoisted(() => vi.fn());
const mockLeaderboard = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/shared")>();
  return {
    ...actual,
    usePermissions: () => ({ effectiveRole: mockRole.current }),
  };
});

vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u-1", email: "kam@test.com" }, effectiveRole: mockRole.current }),
}));

vi.mock("@/features/crm/hooks", () => ({
  useOportunidadCotizaciones: () => mockCotizaciones(),
  useLeaderboardVendedores: () => mockLeaderboard(),
}));

import OportunidadCotizacionesList from "../OportunidadCotizacionesList";
import { OportunidadGanadaBanner } from "../oportunidadDetalle/OportunidadGanadaBanner";
import LeaderboardVendedores from "../LeaderboardVendedores";
import { OportunidadKpisCards } from "../oportunidadDetalle/OportunidadKpisCards";
import OportunidadMontosFields from "../nuevaOportunidad/OportunidadMontosFields";
import type { OportunidadFormState } from "@/features/crm/hooks";

beforeEach(() => {
  mockRole.current = "vendedor";
  mockCotizaciones.mockReturnValue({
    data: [
      {
        id: "cot-1",
        folio: "COT-001",
        estado: "Aceptada",
        subtotal: 5000,
        moneda: "USD",
        created_at: "2026-10-01T12:00:00Z",
        fecha_envio: "2026-10-01T12:00:00Z",
        embarque_id: "emb-1",
      },
    ],
    isLoading: false,
  });
  mockLeaderboard.mockReturnValue({
    data: [{ vendedor: "kam@test.com", moneda: "USD", cerrado: 10000, cuota: 20000, avance: 50 }],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
});

describe("P1 #11 · visibilidad de enlaces /embarques/:id según rol", () => {
  it("oculta <Link> a /embarques para vendedor y muestra texto plano", () => {
    mockRole.current = "vendedor";
    render(
      <MemoryRouter>
        <OportunidadCotizacionesList oportunidadId="op-1" />
        <OportunidadGanadaBanner cotizacionGanadoraId="cot-1" embarqueGanadorId="emb-1" />
      </MemoryRouter>,
    );

    expect(screen.queryByRole("link", { name: /ver embarque/i })).toBeNull();
    expect(screen.getAllByText(/generado/i).length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /ver cotización/i })).toBeInTheDocument();
  });

  it("muestra <Link> a /embarques para admin", () => {
    mockRole.current = "admin";
    render(
      <MemoryRouter>
        <OportunidadCotizacionesList oportunidadId="op-1" />
        <OportunidadGanadaBanner cotizacionGanadoraId="cot-1" embarqueGanadorId="emb-1" />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: /ver embarque de COT-001/i })).toHaveAttribute("href", "/embarques/emb-1");
    expect(screen.getByRole("link", { name: /ver embarque$/i })).toHaveAttribute("href", "/embarques/emb-1");
  });
});

describe("P2 · CRM UI labels", () => {
  it("LeaderboardVendedores muestra 'Cerrado' y nunca 'USDUSD'", () => {
    const { container } = render(<LeaderboardVendedores />);
    expect(screen.getByText("Cerrado")).toBeInTheDocument();
    expect(container.textContent).not.toContain("USDUSD");
  });

  it("OportunidadKpisCards y OportunidadMontosFields muestran 'Valor estimado'", () => {
    const form = {
      monto_estimado: 1000,
      moneda: "USD",
      probabilidad: 50,
      fecha_estimada_cierre: "",
      fecha_cierre_real: "",
      valor_real: 1200,
    } as unknown as OportunidadFormState;

    render(
      <>
        <OportunidadKpisCards
          etapa={{ id: "e-1", nombre: "Negociación", color: "#000" }}
          montoEstimado={1000}
          valorReal={1200}
          probabilidad={50}
          moneda="USD"
        />
        <OportunidadMontosFields form={form} set={() => {}} esGanada />
      </>,
    );

    expect(screen.getAllByText("Valor estimado")).toHaveLength(2);
    expect(screen.getAllByText("Valor real")).toHaveLength(2);
  });
});
