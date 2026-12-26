import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { PortalUsuariosTab } from "../PortalUsuariosTab";
import { UsuariosToolbar } from "../UsuariosToolbar";

vi.mock("@/features/admin/hooks/usuario", () => ({
  useUsuariosPortalCliente: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }),
  useUsuariosPortalAgente: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }),
  useDeletePortalUser: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

describe("PortalUsuariosTab y UsuariosToolbar (Ola 5)", () => {
  it("muestra estado vacío explícito con enlace en Portal Cliente", () => {
    render(
      <MemoryRouter>
        <PortalUsuariosTab tipo="cliente" />
      </MemoryRouter>,
    );
    expect(screen.getByText("Aún no hay clientes con acceso al Portal Cliente.")).toBeVisible();
    expect(screen.getByRole("link", { name: "Ir a clientes" })).toHaveAttribute("href", "/clientes");
  });

  it("muestra estado vacío explícito con enlace en Portal Agente", () => {
    render(
      <MemoryRouter>
        <PortalUsuariosTab tipo="agente" />
      </MemoryRouter>,
    );
    expect(screen.getByText("Aún no hay agentes con acceso al Portal Agente.")).toBeVisible();
    expect(screen.getByRole("link", { name: "Ir a agentes" })).toHaveAttribute("href", "/costeo/agentes");
  });

  it("asigna min-w-[220px] flex-1 al buscador de correo en UsuariosToolbar", () => {
    render(
      <UsuariosToolbar
        busqueda=""
        onBusquedaChange={vi.fn()}
        filtroRol="todos"
        onFiltroRolChange={vi.fn()}
        totalFiltrados={5}
        total={5}
        activos={4}
        filtroEstado="todos"
        onFiltroEstadoChange={vi.fn()}
      />,
    );
    const input = screen.getByRole("searchbox", { name: "Buscar por correo" });
    expect(input.parentElement).toHaveClass("sm:min-w-56", "flex-1", "w-full");
  });
});
