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
  it("mantiene visibles las pestañas cuando la pestaña activa carga o falla", () => {
    render(
      <MemoryRouter initialEntries={["/usuarios"]}>
        <Usuarios />
      </MemoryRouter>,
    );
    expect(screen.getByRole("tablist")).toHaveClass("flex-wrap");
    expect(screen.getByRole("tab", { name: "Internos" })).toBeVisible();
    const portalTab = screen.getByRole("tab", { name: "Portal Cliente" });
    expect(portalTab).toBeVisible();
    fireEvent.mouseDown(portalTab);
    fireEvent.click(portalTab);
    expect(screen.getByRole("tablist")).toBeVisible();
    expect(screen.getByRole("tab", { name: "Brokers" })).toBeVisible();
  });
});
