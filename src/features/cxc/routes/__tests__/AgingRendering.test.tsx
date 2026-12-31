import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { withNuqsTestingAdapter } from "nuqs/adapters/testing";
import { formatCurrency } from "@/lib/formatters";
import { TooltipProvider } from "@/components/ui/tooltip";
import CxcAging from "../CxcAging";
import CxpAging from "@/features/cxp/routes/CxpAging";

const { rpc, mobile } = vi.hoisted(() => ({ rpc: vi.fn(), mobile: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/hooks/shared/useOrgFilter", () => ({ useOrgFilter: () => ({ organizationId: "org-a" }) }));
vi.mock("@/hooks/shared", () => ({ useIsMobile: mobile, useCargaExpirada: () => false }));
vi.mock("@/features/cxc/components/CxcAgingDrillDownDialog", () => ({ CxcAgingDrillDownDialog: () => null }));
vi.mock("@/features/cxp/components/AgingDrillDownDialog", () => ({ AgingDrillDownDialog: () => null }));

const fila = {
  cliente_id: "c", cliente_nombre: "Cliente A", proveedor_id: "p", proveedor_nombre: "Proveedor A",
  moneda: "EUR", num_facturas: 2, saldo_total: 70, vigente: 45, d_1_30: 0, d_31_60: 30, d_61_90: -5, mas_90: 0,
};

describe.each([
  ["cxc_aging_clientes", CxcAging, "Cliente A", 300_000],
  ["cxp_aging_proveedores", CxpAging, "Proveedor A", 60_000],
] as const)("%s", (servicio, Route, nombre, vigencia) => {
  async function abrir(movil: boolean) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const Nuqs = withNuqsTestingAdapter({ hasMemory: true });
    mobile.mockReturnValue(movil);
    rpc.mockResolvedValueOnce({ data: [fila, { ...fila, moneda: "USD", num_facturas: 1,
      saldo_total: 12, vigente: 12, d_31_60: 0, d_61_90: 0 }], error: null });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter><Nuqs><TooltipProvider><Route /></TooltipProvider></Nuqs></MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText(nombre);
    expect(rpc).toHaveBeenLastCalledWith(servicio, { p_org: "org-a", p_fecha: expect.any(String) });
    expect(client.getQueryCache().getAll()[0].options).toMatchObject({ staleTime: vigencia });
    fireEvent.click(screen.getByRole("button", { name: "EUR" }));
  }

  it("conserva el orden y sólo destaca saldos vencidos positivos", async () => {
    await abrir(false);
    const celdas = within(screen.getByRole("table")).getAllByRole("cell");
    expect(within(celdas[0]).getByText(nombre)).toBeInTheDocument();
    expect(celdas.slice(1).map((c) => c.textContent)).toEqual([
      "2", formatCurrency(45, "EUR"), "—", formatCurrency(30, "EUR"),
      formatCurrency(-5, "EUR"), "—", formatCurrency(70, "EUR"),
    ]);
    expect(celdas.filter((c) => c.querySelector(".text-destructive"))).toEqual([celdas[4]]);
  });

  it("conserva la moneda y muestra la cubeta positiva más vencida en móvil", async () => {
    await abrir(true);
    expect(screen.getByText("2 facturas")).toBeInTheDocument();
    expect(screen.getByText("Cubeta más vencida: 31-60 días")).toBeInTheDocument();
    expect(screen.getByText(formatCurrency(70, "EUR"))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "USD" }));
    expect(screen.getByText("1 factura")).toBeInTheDocument();
    expect(screen.getByText("Cubeta más vencida: Vigente")).toBeInTheDocument();
  });
});
