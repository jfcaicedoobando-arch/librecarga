import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import CrmLayout from "../CrmLayout";

vi.mock("@/features/crm/hooks", () => ({
  useActividadesVencidasCount: () => ({ data: 3 }),
  useCrmHotkeys: vi.fn(),
}));

vi.mock("@/hooks/shared", () => ({
  usePermissions: () => ({
    canConfigurarCrm: true,
    canCrearLead: true,
    canCrearOportunidad: false,
    canCrearActividad: false,
    canGestionarLeadsEnLote: false,
    isSuperAdmin: true,
  }),
}));

vi.mock("@/features/crm/components/QuickAddMenu", () => ({
  default: () => <div data-testid="quick-add" />,
}));

vi.mock("@/features/crm/components/CrmCommandPalette", () => ({
  default: () => null,
}));

describe("CrmLayout", () => {
  it("renderiza los enlaces de Propiedades, Puntaje y Configuración con estado activo e inactivo", () => {
    const { rerender } = render(
      <MemoryRouter key="prop" initialEntries={["/crm/propiedades"]}>
        <CrmLayout />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: "Propiedades" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Puntaje" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("link", { name: "Configuración" })).not.toHaveAttribute("aria-current");
    expect(screen.getByText("3")).toBeInTheDocument();

    rerender(
      <MemoryRouter key="puntaje" initialEntries={["/crm/puntaje"]}>
        <CrmLayout />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Puntaje" })).toHaveAttribute("aria-current", "page");

    rerender(
      <MemoryRouter key="cfg" initialEntries={["/crm/configuracion"]}>
        <CrmLayout />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Configuración" })).toHaveAttribute("aria-current", "page");
  });
});
