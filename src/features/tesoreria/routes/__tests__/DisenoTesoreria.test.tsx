import { MemoryRouter } from "react-router";
import { render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import Tesoreria from "../Tesoreria";
import TesoreriaCuentas from "../TesoreriaCuentas";

const cuenta = { id: "usd", banco: "Banco", alias: "Dólares", moneda: "USD", saldo_inicial: 72,
  fecha_saldo_inicial: "2026-08-13", activa: true };
const resumen = {
  cuentas: [cuenta], saldos_por_moneda: { USD: 72 }, saldo_bancos_mxn: 1440, tipo_cambio_usd: 20,
  tipo_cambio_fecha: "2026-08-13", cartera_vencida_count: 1, cartera_vencida_total_mxn: 2000,
  top_deudores: [{ nombre: "Cliente USD", moneda: "USD", saldo: 100, dias: 5 }], top_acreedores: [],
  cxp_vencidas_total_mxn: 0, cxp_vencidas_count: 0, flujo: {
    por_cobrar_mxn: 0, por_pagar_mxn: 0, flujo_neto_mxn: 0, por_cobrar_usd: 100, por_pagar_usd: 25,
    flujo_neto_usd: 75, por_cobrar_eur: 0, por_pagar_eur: 0, flujo_neto_eur: 0, por_cobrar_total_mxn: 2000,
    por_pagar_total_mxn: 500, flujo_incompleto: false,
  },
};
const mocks = vi.hoisted(() => ({ cuentas: vi.fn(), pendientes: vi.fn(), saldos: vi.fn() }));
vi.mock("@/features/tesoreria/hooks", () => ({
  useResumenTesoreria: () => ({ data: resumen }),
  useMovimientosPendientes: mocks.pendientes,
  useFlujoProyectado: () => ({ data: { semanas: [], saldo_inicial_disponible: true } }),
}));
vi.mock("@/features/tesoreria/components/GraficoFlujoProyectado", () => ({ default: () => <p>Proyección de prueba</p> }));
vi.mock("@/features/catalogos", () => ({ TipoCambioFallbackBanner: () => null }));
vi.mock("@/features/catalogos/hooks", () => ({ useExchangeRates: () => ({ data: { esFallback: false } }) }));
vi.mock("@/hooks/shared/usePdfExport", () => ({ usePdfExport: () => ({ isExporting: false, run: vi.fn() }) }));
vi.mock("../../hooks/useTesoreriaCuentasController", () => ({ useTesoreriaCuentasController: mocks.cuentas }));
vi.mock("../../hooks/useTesoreriaCuentas", () => ({ useSaldosCuentas: mocks.saldos }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ canAdminCuentasBancarias: false }) }));
vi.mock("../_sections/DialogTraspasoCuentas", () => ({ DialogTraspasoCuentas: () => null }));

it("conserva el desglose por moneda y las acciones del resumen sin anidar superficies", async () => {
  mocks.pendientes.mockReturnValue({ data: 2 });
  const vista = () => <MemoryRouter><TooltipProvider><Tesoreria /></TooltipProvider></MemoryRouter>;
  const { container, rerender } = render(vista());
  expect(await screen.findByText("Proyección de prueba")).toBeVisible();
  expect(screen.getByRole("button", { name: "Reporte PDF" })).toBeEnabled();
  expect(screen.getByRole("link", { name: "Ir a conciliación" })).toHaveAttribute("href", "/tesoreria/conciliacion");
  expect(screen.getByRole("link", { name: "Ver 90 días" })).toHaveAttribute("href", "/tesoreria/flujo");
  expect(within(screen.getByRole("region", { name: "Top 5 USD" })).getByText("Cliente USD")).toBeVisible();
  expect(screen.getByText("Sin proveedores con facturas vencidas.")).toBeVisible();
  expect(screen.getByRole("table")).toHaveTextContent("75.00");
  expect(container.querySelector(".lc-workspace .lc-workspace")).toBeNull();
  mocks.pendientes.mockReturnValue({ isError: true });
  rerender(vista());
  expect(screen.getByText("Movimientos pendientes por verificar.")).toBeVisible();
  expect(screen.queryByRole("link", { name: "Ir a conciliación" })).toBeNull();
});

it("permite la consulta de cuentas y nunca representa saldos desconocidos como cero", () => {
  mocks.cuentas.mockReturnValue({ cuentas: [], open: false });
  mocks.saldos.mockReturnValue({ data: [] });
  const vista = () => <MemoryRouter><TooltipProvider><TesoreriaCuentas /></TooltipProvider></MemoryRouter>;
  const { rerender } = render(vista());
  expect(screen.getByText("Aún no hay cuentas registradas.")).toBeVisible();
  mocks.cuentas.mockReturnValue({ cuentas: [cuenta], open: false });
  mocks.saldos.mockReturnValue({ isError: true });
  rerender(vista());
  expect(screen.getByText(/Saldo actual: No disponible/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Nueva cuenta" })).toBeNull();
  expect(screen.getByRole("link", { name: "Ver conciliación de Dólares" }))
    .toHaveAttribute("href", "/tesoreria/conciliacion?cuenta=usd");
  mocks.saldos.mockReturnValue({ data: [{ id: "usd", saldo: 215.5 }] });
  rerender(vista());
  expect(screen.getByText(/215.50/)).toBeVisible();
});
