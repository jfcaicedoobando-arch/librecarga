import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import MargenMinimoCard from "../MargenMinimoCard";

const { mutate, orgState } = vi.hoisted(() => ({
  mutate: vi.fn(),
  orgState: { organizationId: "org-1" as string | null },
}));

vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveRole: "admin" }) }));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => orgState }));
vi.mock("@/features/configuracion/hooks/useMargenMinimo", () => ({
  useMargenMinimo: () => 8,
  useGuardarMargenMinimo: () => ({ mutate, isPending: false }),
}));

it("deja el margen vacío sin convertirlo en cero y acepta un cero explícito", () => {
  render(<MargenMinimoCard />);
  const input = screen.getByRole("spinbutton", { name: /margen mínimo/i });
  const guardar = screen.getByRole("button", { name: "Guardar margen" });
  fireEvent.change(input, { target: { value: "" } });
  expect(input).toHaveValue(null);
  expect(input).toHaveAccessibleDescription("Valor por defecto: 8% Ingresa un margen mínimo.");
  expect(guardar).toBeDisabled();
  fireEvent.click(guardar);
  expect(mutate).not.toHaveBeenCalled();

  fireEvent.change(input, { target: { value: "0" } });
  expect(guardar).toBeEnabled();
  fireEvent.click(guardar);
  expect(mutate).toHaveBeenCalledWith(0);
});

it("resetea el input local al cambiar organizationId", () => {
  orgState.organizationId = "org-1";
  const { rerender } = render(<MargenMinimoCard />);
  const input = screen.getByRole("spinbutton", { name: /margen mínimo/i });
  fireEvent.change(input, { target: { value: "15" } });
  expect(input).toHaveValue(15);

  orgState.organizationId = "org-2";
  rerender(<MargenMinimoCard />);
  expect(input).toHaveValue(8);
});
