/**
 * Ola 4 · N28: gating de botones por rol en /comisiones — mismos roles que
 * la RPC/RLS de liquidaciones (admins + contador/tesorero). Gerentes ven la
 * tabla pero sin botones de gestión.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { createWrapper } from "@/test/utils/queryWrapper";
import { TabLiquidaciones } from "../TabLiquidaciones";

const { mockUseAuth, mockUseLiquidaciones, mockAprobar } = vi.hoisted(() => ({
  mockAprobar: vi.fn(),
  mockUseAuth: vi.fn(),
  mockUseLiquidaciones: vi.fn(),
}));

vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: mockUseAuth }));
vi.mock("@/features/comisiones/hooks", () => ({
  useLiquidaciones: mockUseLiquidaciones,
  useGenerarLiquidacion: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  useRegistrarPagoLiquidacion: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  useAprobarLiquidacion: () => ({ mutate: mockAprobar, isPending: false }),
  useCancelarLiquidacion: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
}));

const LIQ_ROW = {
  id: "l1",
  vendedora_id: "v1",
  periodo: "2024-01",
  total_mxn: 100,
  fecha_pago: null,
  referencia: null,
  estado: "Generada",
  aprobada_at: "2024-02-01T10:00:00Z",
};

function renderTab(effectiveRole: string | null) {
  mockUseAuth.mockReturnValue({ effectiveRole });
  mockUseLiquidaciones.mockReturnValue({ data: [LIQ_ROW], isLoading: false });
  return render(<MemoryRouter><TabLiquidaciones vendedoras={[]} /></MemoryRouter>, { wrapper: createWrapper() });
}

describe("TabLiquidaciones — gating por rol (Ola 4 · N28)", () => {
  it("abre sólo la liquidación seleccionada sin ampliar los permisos del usuario", () => {
    mockUseAuth.mockReturnValue({ effectiveRole: "gerente_visor" });
    mockUseLiquidaciones.mockReturnValue({
      data: [LIQ_ROW, { ...LIQ_ROW, id: "l2", periodo: "2024-02" }],
      isLoading: false,
    });
    render(<MemoryRouter><TabLiquidaciones vendedoras={[]} origen="l2" /></MemoryRouter>, { wrapper: createWrapper() });
    expect(screen.getByText("2024-02")).toBeVisible();
    expect(screen.queryByText("2024-01")).not.toBeInTheDocument();
    expect(screen.queryByText(/Registrar pago/i)).not.toBeInTheDocument();
  });
  it("identifica a la vendedora de la liquidación antes de registrar el pago", () => {
    mockUseAuth.mockReturnValue({ effectiveRole: "contador" });
    mockUseLiquidaciones.mockReturnValue({
      data: [LIQ_ROW, { ...LIQ_ROW, id: "l2", vendedora_id: "v2" }],
      isLoading: false,
    });
    render(<MemoryRouter><TabLiquidaciones vendedoras={[
      { id: "v1", nombre: "Ana", email: "ana@example.com", estadoIdentidad: "resuelta", identidadResuelta: true },
      { id: "v2", nombre: "Irma", email: "irma@example.com", estadoIdentidad: "resuelta", identidadResuelta: true },
    ]} /></MemoryRouter>, { wrapper: createWrapper() });
    fireEvent.click(screen.getAllByRole("button", { name: "Registrar pago" })[1]!);
    const dialogo = screen.getByRole("dialog", { name: /2024-01/ });
    expect(within(dialogo).getByText(/Vendedora: Irma/)).toBeInTheDocument();
    expect(within(dialogo).queryByText(/Vendedora: Ana/)).not.toBeInTheDocument();
  });

  it("reintenta una lectura fallida sin mostrar una lista vacía", () => {
    mockUseAuth.mockReturnValue({ effectiveRole: "contador" });
    const refetch = vi.fn();
    mockUseLiquidaciones.mockReturnValue({ isError: true, refetch });
    render(<MemoryRouter><TabLiquidaciones vendedoras={[]} /></MemoryRouter>, { wrapper: createWrapper() });
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(refetch).toHaveBeenCalledOnce();
    expect(screen.queryByText(/Sin liquidaciones registradas/)).not.toBeInTheDocument();
  });

  it("contador ve el botón Generar liquidación y Registrar pago", () => {
    renderTab("contador");
    expect(screen.getByText(/Generar liquidación/i)).toBeInTheDocument();
    expect(screen.getByText(/Registrar pago/i)).toBeInTheDocument();
  });

  it("tesorero ve los botones de gestión", () => {
    renderTab("tesorero");
    expect(screen.getByText(/Generar liquidación/i)).toBeInTheDocument();
    expect(screen.getByText(/Registrar pago/i)).toBeInTheDocument();
  });

  it("gerente_visor ve la tabla sin botones de gestión", () => {
    renderTab("gerente_visor");
    expect(screen.queryByText(/Generar liquidación/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Registrar pago/i)).not.toBeInTheDocument();
    expect(screen.getByText("2024-01")).toBeInTheDocument();
  });

  it("gerente_comercial no genera ni paga una liquidación ya aprobada", () => {
    renderTab("gerente_comercial");
    expect(screen.queryByText(/Generar liquidación/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Registrar pago/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aprobar" })).not.toBeInTheDocument();
  });

  it("sin aprobación, contabilidad no ve Registrar pago y la fila dice Por aprobar", () => {
    mockUseAuth.mockReturnValue({ effectiveRole: "contador" });
    mockUseLiquidaciones.mockReturnValue({ data: [{ ...LIQ_ROW, aprobada_at: null }], isLoading: false });
    render(<MemoryRouter><TabLiquidaciones vendedoras={[]} /></MemoryRouter>, { wrapper: createWrapper() });
    expect(screen.getByText("Por aprobar")).toBeInTheDocument();
    expect(screen.queryByText(/Registrar pago/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aprobar" })).not.toBeInTheDocument();
  });

  it("gerencia aprueba la liquidación pendiente tras confirmar", async () => {
    mockAprobar.mockReset();
    mockUseAuth.mockReturnValue({ effectiveRole: "gerente_comercial" });
    mockUseLiquidaciones.mockReturnValue({ data: [{ ...LIQ_ROW, aprobada_at: null }], isLoading: false });
    render(<MemoryRouter><TabLiquidaciones vendedoras={[]} /></MemoryRouter>, { wrapper: createWrapper() });
    fireEvent.click(screen.getByRole("button", { name: "Aprobar" }));
    const alerta = await screen.findByRole("alertdialog");
    fireEvent.click(within(alerta).getByRole("button", { name: "Aprobar" }));
    expect(mockAprobar).toHaveBeenCalledWith("l1", expect.anything());
  });

  it("admin ve los botones de gestión", () => {
    renderTab("admin");
    expect(screen.getByText(/Generar liquidación/i)).toBeInTheDocument();
  });
});
