import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import Usuarios from "../Usuarios";

const state = vi.hoisted(() => ({
  internos: { data: [], isLoading: true, isError: false, refetch: vi.fn() },
  cliente: { data: [], isLoading: false, isError: true, refetch: vi.fn() },
  agente: { data: [], isLoading: false, isError: false, refetch: vi.fn() },
}));

vi.mock("@/hooks/shared", () => ({ useDocumentTitle: vi.fn(), useCargaExpirada: () => false }));
vi.mock("@/features/admin/hooks/usuario", () => ({
  useUsuarios: () => state.internos,
  useUsuariosPortalCliente: () => state.cliente,
  useUsuariosPortalAgente: () => state.agente,
}));
vi.mock("../UsuariosInternosTab", () => ({ UsuariosInternosTab: () => <div>Tab internos</div> }));
vi.mock("../PortalUsuariosTab", () => ({ PortalUsuariosTab: ({ tipo }: { tipo: string }) => <div>Portal {tipo}</div> }));
vi.mock("@/features/admin/components/brokers/BrokersTab", () => ({ BrokersTab: () => <div>Tab brokers</div> }));
vi.mock("@/features/admin/components/usuario/NuevoUsuarioDialog", () => ({ default: () => null }));

describe("Usuarios · Tabs fuera de CargaGuard", () => {
  it("mantiene visibles las pestañas y ejecuta reintento en cada tab con error", () => {
    state.internos = { data: [], isLoading: false, isError: true, refetch: vi.fn() };
    state.cliente = { data: [], isLoading: false, isError: true, refetch: vi.fn() };
    state.agente = { data: [], isLoading: false, isError: true, refetch: vi.fn() };
    render(
      <MemoryRouter initialEntries={["/usuarios"]}>
        <Usuarios />
      </MemoryRouter>,
    );
    expect(screen.getByRole("tablist")).toHaveClass("flex-wrap");
    fireEvent.click(screen.getByRole("button", { name: /Reintentar/ }));
    expect(state.internos.refetch).toHaveBeenCalledTimes(1);

    const clienteTab = screen.getByRole("tab", { name: "Portal Cliente" });
    fireEvent.mouseDown(clienteTab);
    fireEvent.click(clienteTab);
    fireEvent.click(screen.getByRole("button", { name: /Reintentar/ }));
    expect(state.cliente.refetch).toHaveBeenCalledTimes(1);

    const agenteTab = screen.getByRole("tab", { name: "Portal Agente" });
    fireEvent.mouseDown(agenteTab);
    fireEvent.click(agenteTab);
    fireEvent.click(screen.getByRole("button", { name: /Reintentar/ }));
    expect(state.agente.refetch).toHaveBeenCalledTimes(1);

    expect(screen.getByRole("tab", { name: "Brokers" })).toBeVisible();
  });
});
