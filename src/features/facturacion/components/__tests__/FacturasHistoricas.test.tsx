import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FacturasHistoricas } from "../FacturasHistoricas";
import { consultarFacturasHistoricas } from "../../services/facturasHistoricas";

const ctx = vi.hoisted(() => ({
  rpc: vi.fn(), assertCurrent: vi.fn(), userId: "contador", generation: 4, organizationId: "empresa",
}));
vi.mock("@/lib/auth/authOperationScope", () => ({ captureAuthDataScope: () => ctx }));
vi.mock("@/services/conciliacion2027", () => ({ clienteConciliacion: () => ctx }));

const uuid = "10000000-2222-4333-8444-555555555555";
const ficha = {
  id: uuid, factura: null, fecha: "2026-06-19", folio: "939", uuid,
  moneda: "USD", subtotal: 26000, iva: 100, total: 26100, totalMigrado: null, estado: "ausente", tc: 18,
};

function cargar(empresa = "empresa") {
  render(<QueryClientProvider client={new QueryClient()}>
    <MemoryRouter><FacturasHistoricas cliente="cliente" empresa={empresa} /></MemoryRouter>
  </QueryClientProvider>);
}

describe("Expediente del ERP anterior", () => {
  beforeEach(() => vi.resetAllMocks());
  it("distingue la ficha omitida de una venta migrada conservando el enlace al original", async () => {
    ctx.rpc.mockResolvedValue({ data: [ficha, {
      ...ficha, id: "10000000-2222-4333-8444-555555555556", factura: uuid, folio: "937", totalMigrado: 5450,
      estado: "incompleta", total: 5470, subtotal: 5450, iva: 20,
    }] });
    cargar();
    fireEvent.click(await screen.findByText(/939 · USD 26,100.00 · Folio recuperado/));
    expect(screen.getByText(/Subtotal USD 26,000.00/)).toHaveTextContent("IVA USD 100.00");
    fireEvent.click(screen.getByText(/937 · USD 5,470.00/));
    expect(screen.getByRole("link")).toHaveAttribute("href", `/facturacion/${uuid}`);
    expect(ctx.rpc).toHaveBeenCalledWith("ag19_consultar_facturas", { p_cliente: "cliente" });
  });
  it("oculta el componente al cambiar de empresa y descarta respuestas de otra sesión", async () => {
    cargar("otra");
    expect(ctx.rpc).not.toHaveBeenCalled();
    ctx.rpc.mockResolvedValue({ data: [ficha] });
    ctx.assertCurrent.mockImplementationOnce(() => { throw new Error("Otra sesión"); });
    await expect(consultarFacturasHistoricas("cliente")).rejects.toThrow("Otra sesión");
  });
  it("conserva el expediente normal antes del despliegue y señala errores de lectura", async () => {
    ctx.rpc.mockResolvedValueOnce({ error: { code: "PGRST202" } }).mockResolvedValueOnce({ error: { code: "XX" } })
      .mockResolvedValueOnce({ data: [ficha] });
    await expect(consultarFacturasHistoricas("cliente")).resolves.toEqual([]);
    cargar();
    expect(await screen.findByText(/No se pudieron cargar las facturas/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText(/939 · USD 26,100.00/)).toBeVisible();
  });
});
