import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExpedienteContable } from "../ExpedienteContable";
import { expedienteContable, type MovimientoExpediente } from "../../domain/expedienteContable";

const mock = vi.hoisted(() => ({ bridge: vi.fn(), role: "contador", platform: false, org: "org" }));
vi.mock("@/hooks/shared/usePermissions", () => ({
  usePermissions: () => ({ role: mock.role, isSuperAdmin: mock.platform }),
}));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => ({ organizationId: mock.org }) }));
vi.mock("@/features/contabilidad/services/bridge", () => ({ bridge: mock.bridge }));

const shipment = "af51ca02-992a-4caa-bd00-112fadef5582";
const source = "bf51ca02-992a-4caa-bd00-112fadef5582";
const id = "cf51ca02-992a-4caa-bd00-112fadef5582";
const invoice = "df51ca02-992a-4caa-bd00-112fadef5582";
const base: MovimientoExpediente = {
  id, kind: "accrual_income", source, reference: "Flete", state: "active", currency: "USD",
  rate: 19, date: "2026-03-02", support: source, amount: 60.19, originalAmount: 100.19,
  coveredAmount: 40, coveredOn: "2026-04-01",
  allocations: [{ shipmentId: shipment, amount: 60.19, mode: "Marítimo", reference: "EXP" }],
};
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const tree = () => (
    <MemoryRouter>
      <QueryClientProvider client={client}><ExpedienteContable embarqueId={shipment} /></QueryClientProvider>
    </MemoryRouter>
  );
  const view = render(tree());
  return () => view.rerender(tree());
}
afterEach(() => {
  cleanup();
  mock.role = "contador";
  mock.org = "org";
  mock.platform = false;
  mock.bridge.mockReset();
});
describe("Expediente contable", () => {
  it("valida soporte, distribución y últimas versiones sin sumar divisas o bajas", () => {
    const result = expedienteContable([
      { ...base, version: 2 }, { ...base, version: 1, amount: 100.19 },
      { ...base, kind: "accrual_cost", currency: "MXN", rate: 1 },
      { ...base, source: id, support: id, rate: 1 },
      { ...base, source: invoice, support: invoice, coveredAmount: 39.99 },
      { ...base, source: shipment, support: shipment, allocations: [] },
      { ...base, source: "baja", state: "cancelled" },
      { ...base, source: "error" },
      { ...base, kind: "commission", state: "excluded", amount: 0 },
    ], shipment);
    expect(result.reviewCount).toBe(4);
    expect(result.rows).toHaveLength(8);
    expect(result.totals).toEqual([
      { currency: "USD", income: 60.19, cost: 0 },
      { currency: "MXN", income: 0, cost: 60.19 },
    ]);
    expect(result.rows.map((r) => r.state)).toContain("Sin comisión");
  });
  it("muestra el residual, permite corregir la relación y abre el evento y la factura", async () => {
    mock.bridge.mockResolvedValue({ linked: true, events: [base,
      { ...base, source: invoice, kind: "sale", reference: "Factura" },
      { ...base, source: invoice, state: "pending", reference: "Custodia", issue: "Falta el vínculo" },
    ] });
    mount();
    expect(await screen.findByRole("region", { name: "Expediente contable" })).toBeVisible();
    expect(mock.bridge).toHaveBeenCalledWith("org", "shipment", { id: shipment });
    expect(screen.getByText(/Residual .*60\.19/)).toBeVisible();
    expect(screen.getAllByRole("link", { name: "Abrir factura" })[0]).toHaveAttribute("href", "/facturacion/" + invoice);
    expect(screen.getAllByRole("link", { name: "Ver envío y soporte" })[0]).toHaveAttribute("href", "/contabilidad/librepaq?evento=" + id);
    fireEvent.click(screen.getByRole("button", { name: "Solo por revisar" }));
    expect(screen.getByText("Falta el vínculo")).toBeVisible();
    expect(screen.queryByText(/Flete/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ver todos" }));
    expect(screen.getByText(/Flete/)).toBeVisible();
  });
  it("distingue una reversión aprobada de una baja sin póliza y separa la comisión de su pago", async () => {
    mock.bridge.mockResolvedValue({ linked: true, events: [
      { ...base, kind: "accrual_cost", state: "cancelled", status: "approved", polizaId: "REV1", cancelledOn: "2026-04-10" },
      { ...base, state: "cancelled", status: "approved" },
      { ...base, kind: "commission", support: invoice },
      { ...base, kind: "commission_payment", shipmentAmount: 5 },
    ] });
    mount();
    expect(await screen.findByText(/Reversión registrada/)).toBeVisible();
    expect(screen.getByText("Póliza de reversión del acuse · REV1")).toBeVisible();
    expect(screen.getByText(/Baja en origen/)).toBeVisible();
    expect(screen.queryByText(/Residual/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Revisar comisión" })).toHaveAttribute("href", "/comisiones?origen=" + source);
    expect(screen.getByText(/En este embarque .*5\.00/)).toBeVisible();
  });
  it("no atribuye al expediente el total de un pago por lote sin distribución ni repite versiones", async () => {
    const payment = { ...base, source: "lot:" + source, kind: "payment", amount: 1245, reference: "Transferencia" };
    mock.bridge.mockResolvedValue({ linked: true, events: [
      { ...payment, version: 1, shipmentAmount: 700 },
      { ...payment, version: 2 },
      { ...payment, kind: "receipt", shipmentAmount: 248.5 },
    ] });
    mount();
    expect(await screen.findByText("Sin importe atribuido a este embarque.")).toBeVisible();
    expect(screen.getByText(/En este embarque .*248\.50/)).toBeVisible();
    expect(screen.queryByText(/700\.00|1,?245\.00/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Pendiente de facturar/)).not.toBeInTheDocument();
  });
  it.each(["operador", "auxiliar_contable", "super_admin", "tesorero"])("no hace consultas como %s", (role) => {
    mock.role = role;
    mount();
    expect(mock.bridge).not.toHaveBeenCalled();
  });
  it("no consulta con superadmin en modo de soporte", () => {
    mock.platform = true;
    mount();
    expect(mock.bridge).not.toHaveBeenCalled();
  });
  it("no reutiliza el expediente de la empresa anterior si se cambia a una empresa sin integración", async () => {
    mock.bridge.mockResolvedValueOnce({ linked: true, events: [base] }).mockResolvedValue({ linked: false, events: [] });
    const rerender = mount();
    expect(await screen.findByText(/Flete/)).toBeVisible();
    mock.org = "otro";
    rerender();
    await waitFor(() => expect(mock.bridge).toHaveBeenLastCalledWith("otro", "shipment", { id: shipment }));
    expect(screen.queryByRole("region", { name: "Expediente contable" })).not.toBeInTheDocument();
  });
  it("ofrece reintento sin publicar datos incompletos al fallar la consulta", async () => {
    mock.bridge.mockRejectedValueOnce(new Error()).mockResolvedValue({ linked: true, events: [] });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText(/aún no tiene movimientos/)).toBeVisible();
  });
});
