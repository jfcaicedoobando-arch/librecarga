import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AyudaApunte } from "../AyudaApunte";

const permiso = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: permiso }));

const fecha = "2026-08-21";
it("permite cotejar el pago del día y las facturas antes de mostrar la captura manual", () => {
  permiso.mockReturnValue({ role: "tesorero", canCapturarMovimientoBancario: true });
  render(<AyudaApunte cargo fecha={fecha} captura={<button>Capturar</button>} />);
  expect(screen.getByText("Capturar")).not.toBeVisible();
  fireEvent.click(screen.getByText("¿Falta un pago?"));
  expect(screen.getByRole("link", { name: /Revisar pagos/ })).toHaveAttribute(
    "href", "/compras/pagos?desde=2026-08-21&hasta=2026-08-21",
  );
  expect(screen.getByRole("link", { name: /facturas por pagar/ })).toHaveAttribute("href", "/compras/por-pagar");
  for (const link of screen.getAllByRole("link")) {
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  }
  expect(screen.getByText(/Guardar aclaración/)).toBeVisible();
  expect(screen.getByText(/puede duplicar el cargo/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Capturar" })).toBeVisible();
});

it("dirige los abonos a recibidos y cobranza sin sugerir captura cuando falta la acción", () => {
  permiso.mockReturnValue({ role: "admin_org", canCapturarMovimientoBancario: true });
  render(<AyudaApunte cargo={false} fecha={fecha} />);
  fireEvent.click(screen.getByText("¿Falta un cobro?"));
  expect(screen.getByRole("link", { name: /cobros recibidos/ })).toHaveAttribute(
    "href", "/tesoreria/pagos?vista=recibidos&desde=2026-08-21&hasta=2026-08-21",
  );
  expect(screen.getByRole("link", { name: /Revisar cobranza/ })).toHaveAttribute("href", "/cobranza");
  expect(screen.queryByText(/movimiento manual/)).toBeNull();
});

it("respeta cada permiso de consulta y el de captura por separado", () => {
  permiso.mockReturnValue({ role: "ejecutivo_cobranza", canCapturarMovimientoBancario: false });
  render(<AyudaApunte cargo fecha={fecha} captura={<button>Capturar</button>} />);
  fireEvent.click(screen.getByText("¿Falta un pago?"));
  expect(screen.getByRole("link")).toHaveAccessibleName(/Revisar pagos/);
  expect(screen.queryByText(/facturas por pagar/)).toBeNull();
  expect(screen.queryByText("Capturar")).toBeNull();
  expect(screen.queryByText(/movimiento manual/)).toBeNull();
});
