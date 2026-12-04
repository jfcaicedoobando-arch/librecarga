import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import AgenteGarantias from "../AgenteGarantias";

const estado = vi.hoisted(() => ({
  ctx: { data: { agenteId: "ag1", organizationId: "org1", organizacionNombre: "Org", proveedorId: "prov1" as string | null, agenteNombre: "Agente 1", email: "a@a.com" }, isLoading: false, isError: false, refetch: vi.fn() },
  proveedores: [] as { id: string; nombre: string; pais: string | null }[],
}));

vi.mock("@/hooks/shared", () => ({ useDocumentTitle: () => {}, useIsMobile: () => false }));
vi.mock("@/features/portal-agente/hooks", () => ({
  useAgenteContext: () => estado.ctx,
  useAgenteTarifas: () => ({ data: [], isLoading: false, isError: false, isFetching: false, refetch: vi.fn() }),
}));
vi.mock("@/features/costeo/hooks/useNavieraCondiciones", () => ({
  useNavierasCatalogo: () => ({ data: [{ id: "n1", name: "MAERSK", code: "MAEU" }], isLoading: false, isError: false, refetch: vi.fn() }),
  useCondicionesNaviera: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }),
  useProveedoresNaviera: () => ({ data: estado.proveedores, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/features/costeo/components/NavieraCondicionesDialog", () => ({
  NavieraCondicionesDialog: ({ seleccion }: { seleccion: { naviera_nombre: string } | null }) =>
    seleccion ? <div role="dialog">Condiciones de {seleccion.naviera_nombre}</div> : null,
}));

beforeEach(() => {
  estado.ctx = {
    data: { agenteId: "ag1", organizationId: "org1", organizacionNombre: "Org", proveedorId: "prov1", agenteNombre: "Agente 1", email: "a@a.com" },
    isLoading: false, isError: false, refetch: vi.fn(),
  };
  estado.proveedores = [];
});

describe("AgenteGarantias — proveedor vinculado y diálogo de requisito", () => {
  it("habilita Configurar con el proveedor del contexto del agente sin mostrar Proveedor pendiente", () => {
    render(<MemoryRouter><AgenteGarantias /></MemoryRouter>);
    expect(screen.queryByText("Proveedor pendiente")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Configurar" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Condiciones de MAERSK");
  });

  it("abre el diálogo de requisito al hacer clic en Ver requisito cuando no hay proveedor vinculado", () => {
    estado.ctx.data.proveedorId = null;
    render(<MemoryRouter><AgenteGarantias /></MemoryRouter>);
    expect(screen.getByText("Proveedor pendiente")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ver requisito" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("MAERSK · MAEU");
  });
});
