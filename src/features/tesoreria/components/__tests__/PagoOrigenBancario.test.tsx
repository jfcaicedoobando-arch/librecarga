import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { PagoOrigenBancario } from "../PagoOrigenBancario";

const fake = vi.hoisted(() => ({ fetch: vi.fn(), links: vi.fn(), assertCurrent: vi.fn() }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ role: "admin" }) }));
vi.mock("@/lib/auth/authOperationScope", () => ({
  captureAuthDataScope: () => ({ organizationId: "a", role: "admin", userId: "u", generation: 1, assertCurrent: fake.assertCurrent }),
}));
vi.mock("../../services/pagoDetalle", () => ({ fetchPagoDetalle: fake.fetch }));
vi.mock("../../hooks/useVinculosPdfPorMovimiento", () => ({ useVinculosPdfPorMovimiento: fake.links }));

const pago = { tipo: "pago", id: "p", cuenta_bancaria_id: "b", contraparte: "Proveedor local", cuenta_alias: "Banco local" };
const movimiento = { id: "m", cuenta_bancaria_id: "b" };
function abrir(org = "a") {
  const client = new QueryClient();
  fake.links.mockImplementation((ids: string[]) => ({
    data: new Map(ids.map(id => [id, { estado: "vinculado", href: "/tesoreria/conciliacion?cuenta=b&mes=2026-10&linea=l" }])),
  }));
  render(<MemoryRouter><QueryClientProvider client={client}>
    <PagoOrigenBancario org={org} pago="p" cuenta="b" alternativa="Revisar periodo" />
  </QueryClientProvider></MemoryRouter>);
}
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it("abre la evidencia exacta del pago y conserva proveedor y cuenta vigente", async () => {
  fake.fetch.mockResolvedValue({ pago, movimiento });
  abrir();
  expect(await screen.findByRole("link", { name: "Ver evidencia bancaria" })).toHaveAttribute("href",
    "/tesoreria/conciliacion?cuenta=b&mes=2026-10&linea=l");
  expect(screen.getByText("Proveedor local · Banco local")).toBeVisible();
  expect(fake.assertCurrent).toHaveBeenCalledTimes(2);
});
it("omite la consulta si el evento corresponde a otra organización", () => {
  abrir("otra");
  expect(fake.fetch).not.toHaveBeenCalled();
  expect(screen.queryByRole("link")).toBeNull();
});
it.each([{ lote_id: "l" }, { es_ajuste: true }, { cuenta_bancaria_id: "otra" }, { id: "otro" }])(
  "no atribuye una línea a un pago ambiguo o incompatible %o", async cambios => {
    fake.fetch.mockResolvedValue({ pago: { ...pago, ...cambios }, movimiento });
    abrir();
    await waitFor(() => expect(fake.assertCurrent).toHaveBeenCalledTimes(2));
    expect(fake.links.mock.calls.every(([ids]) => ids.length === 0)).toBe(true);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("Revisar periodo")).toBeVisible();
  });
