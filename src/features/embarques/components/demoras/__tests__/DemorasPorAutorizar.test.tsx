import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DemorasPorAutorizar } from "../DemorasPorAutorizar";
import { RechazarDemoraDialog } from "../RechazarDemoraDialog";

const mockRefetch = vi.fn();
const mockMutate = vi.fn();

const mockState = {
  isError: false,
  isFetching: false,
  error: null as unknown,
  data: [] as Array<{ id: string; tipo: "costo" | "venta"; descripcion: string; monto: number; moneda: string; revision: string }>,
};

vi.mock("../../../hooks/useDemorasPorAutorizar", () => ({
  useDemorasPorAutorizar: () => ({
    query: {
      data: mockState.data,
      isError: mockState.isError,
      isFetching: mockState.isFetching,
      error: mockState.error,
      refetch: mockRefetch,
    },
    mutation: {
      isPending: false,
      mutate: mockMutate,
    },
  }),
}));

vi.mock("@/hooks/shared/usePermissions", () => ({
  usePermissions: () => ({ isAdmin: true }),
}));

function wrap(ui: React.ReactElement) {
  const qc = new QueryClient();
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("DemorasPorAutorizar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.isError = false;
    mockState.isFetching = false;
    mockState.error = null;
    mockState.data = [];
  });

  it("muestra ErrorStateInline con Reintentar cuando falla la consulta", () => {
    mockState.isError = true;
    mockState.error = new Error("network timeout");
    wrap(<DemorasPorAutorizar embarqueId="emb-1" />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /reintentar/i }));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it("pide confirmación antes de autorizar una demora", () => {
    mockState.data = [{ id: "d-1", tipo: "costo", descripcion: "Demora contenedor", monto: 2500, moneda: "MXN", revision: "2026-01-01" }];
    wrap(<DemorasPorAutorizar embarqueId="emb-1" />);
    fireEvent.click(screen.getByRole("button", { name: /autorizar/i }));
    expect(mockMutate).not.toHaveBeenCalled();
    expect(screen.getByText(/se habilitará para proforma y pago/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /autorizar demora/i }));
    expect(mockMutate).toHaveBeenCalledWith(
      { ...mockState.data[0], decision: "autorizar" },
      expect.any(Object),
    );
  });
});

describe("RechazarDemoraDialog", () => {
  it("muestra pista de mínimo de caracteres y contador", () => {
    wrap(<RechazarDemoraDialog descripcion="Demora" busy={false} onClose={vi.fn()} onReject={vi.fn()} />);
    expect(screen.getByText(/mínimo 5 caracteres · 0\/500/i)).toBeInTheDocument();
  });
});
