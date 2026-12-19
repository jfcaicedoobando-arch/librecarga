import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { describe, expect, it, vi } from "vitest";
import Proveedores from "../Proveedores";

const permState = { canEditarDirectorioComercial: false };

vi.mock("@/hooks/shared", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/shared")>("@/hooks/shared");
  return {
    ...actual,
    usePermissions: () => permState,
    useDocumentTitle: vi.fn(),
  };
});

vi.mock("@/features/proveedor/hooks/useProveedoresCrear", () => ({
  useProveedoresCrear: () => vi.fn(),
}));
vi.mock("@/features/proveedor/components/ProveedorTable", () => ({
  ProveedorTable: ({ canCreate }: { canCreate: boolean }) => (
    <div data-testid="tabla" data-can-create={String(canCreate)} />
  ),
}));
vi.mock("@/features/proveedor/components/ProveedoresFiltros", () => ({
  ProveedoresFiltros: () => <div />,
}));
vi.mock("@/features/proveedor/components/ProveedoresImportDialog", () => ({
  ProveedoresImportDialog: () => null,
}));
vi.mock("@/features/proveedor/components/ProveedoresProvisionalesAviso", () => ({
  ProveedoresProvisionalesAviso: () => null,
}));
vi.mock("@/features/proveedor/components/NuevoProveedorDialog", () => ({
  default: ({ open }: { open: boolean }) => (open ? <div data-testid="nuevo-dialog" /> : null),
}));

function renderProveedores(search = "?nuevo=1") {
  return render(
    <NuqsTestingAdapter>
      <MemoryRouter initialEntries={[`/compras/proveedores${search}`]}>
        <Proveedores />
      </MemoryRouter>
    </NuqsTestingAdapter>,
  );
}

describe("Proveedores RBAC", () => {
  it("bloquea ?nuevo=1 y acciones de alta sin canEditarDirectorioComercial", () => {
    permState.canEditarDirectorioComercial = false;
    renderProveedores("?nuevo=1");
    expect(screen.queryByTestId("nuevo-dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("tabla")).toHaveAttribute("data-can-create", "false");
    expect(screen.queryByRole("button", { name: /Nuevo Proveedor/i })).not.toBeInTheDocument();
  });

  it("abre ?nuevo=1 y muestra acciones con canEditarDirectorioComercial", () => {
    permState.canEditarDirectorioComercial = true;
    renderProveedores("?nuevo=1");
    expect(screen.getByTestId("nuevo-dialog")).toBeInTheDocument();
    expect(screen.getByTestId("tabla")).toHaveAttribute("data-can-create", "true");
    expect(screen.getAllByRole("button", { name: /Nuevo Proveedor/i })).toHaveLength(2);
  });
});
