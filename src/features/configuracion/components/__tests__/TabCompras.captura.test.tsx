import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import TabCompras from "../TabCompras";

const mocks = vi.hoisted(() => ({
  mutate: vi.fn(),
  organizationId: "org-1" as string | null,
  isSuccess: true,
  umbralActual: 50000,
}));
vi.mock("@/hooks/shared/useOrgActiva", () => ({
  useOrgActiva: () => ({ organizationId: mocks.organizationId }),
}));
vi.mock("@/features/configuracion/hooks/useConfiguracion", () => ({
  useConfiguracion: () => ({ isSuccess: mocks.isSuccess }),
  useConfigValue: () => mocks.umbralActual,
  useUpdateConfiguracion: () => ({ mutate: mocks.mutate, isPending: false }),
}));

beforeEach(() => {
  mocks.mutate.mockClear();
  mocks.organizationId = "org-1";
  mocks.isSuccess = true;
  mocks.umbralActual = 50000;
});

it("distingue un umbral vacío de cero capturado de forma explícita", () => {
  render(<TabCompras />);
  const monto = screen.getByRole("spinbutton", { name: /monto máximo sin liga/i });
  const guardar = screen.getByRole("button", { name: "Guardar monto" });

  fireEvent.change(monto, { target: { value: "" } });
  expect(monto).toHaveValue(null);
  expect(guardar).toBeDisabled();
  expect(mocks.mutate).not.toHaveBeenCalled();

  fireEvent.change(monto, { target: { value: "0" } });
  expect(guardar).toBeEnabled();
  fireEvent.click(guardar);
  expect(mocks.mutate).toHaveBeenCalledWith([
    { categoria: "compras", clave: "umbral_aprobacion_sin_vinculo", valor: 0 },
  ]);
});

it("espera a que cargue la configuración y reinicia al cambiar de organización", () => {
  mocks.isSuccess = false;
  const { rerender } = render(<TabCompras />);
  const monto = screen.getByRole("spinbutton", { name: /monto máximo sin liga/i });
  const guardar = screen.getByRole("button", { name: "Guardar monto" });
  expect(monto).toHaveValue(null);
  expect(guardar).toBeDisabled();

  mocks.isSuccess = true;
  mocks.umbralActual = 75000;
  rerender(<TabCompras />);
  expect(monto).toHaveValue(75000);
  expect(guardar).toBeEnabled();

  mocks.organizationId = "org-2";
  mocks.isSuccess = false;
  mocks.umbralActual = 120000;
  rerender(<TabCompras />);
  expect(monto).toHaveValue(null);
  expect(guardar).toBeDisabled();

  mocks.isSuccess = true;
  rerender(<TabCompras />);
  expect(monto).toHaveValue(120000);
});
