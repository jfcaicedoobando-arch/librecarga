import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const usuariosState = vi.hoisted(() => ({
  data: Array.from({ length: 75 }, (_, i) => ({
    id: String(i),
    email: `usuario${i}@example.invalid`,
  })) as Array<{ id: string; email: string }>,
  isLoading: false,
  isError: false,
  isFetching: false,
  refetch: vi.fn(),
}));

vi.mock("@/features/admin/hooks/useNuevaOrganizacionUsuarios", () => ({
  useNuevaOrganizacionUsuarios: () => usuariosState,
}));

import { NuevaOrganizacionDialog } from "../NuevaOrganizacionDialog";

function makeProps(overrides: Partial<Parameters<typeof NuevaOrganizacionDialog>[0]> = {}) {
  return {
    open: true,
    nombre: "Empresa QA",
    rfc: "",
    ownerUserId: "1",
    isPending: false,
    onOpenChange: vi.fn(),
    onNombreChange: vi.fn(),
    onRfcChange: vi.fn(),
    onOwnerUserIdChange: vi.fn(),
    onCreate: vi.fn(),
    ...overrides,
  };
}

describe("NuevaOrganizacionDialog", () => {
  beforeEach(() => {
    usuariosState.data = Array.from({ length: 75 }, (_, i) => ({
      id: String(i),
      email: `usuario${i}@example.invalid`,
    }));
    usuariosState.isLoading = false;
    usuariosState.isError = false;
    usuariosState.isFetching = false;
    usuariosState.refetch.mockReset();
  });

  it("mantiene el diálogo abierto y anuncia el alta mientras se crea la organización", () => {
    const props = makeProps({ isPending: true });
    render(<NuevaOrganizacionDialog {...props} />);
    expect(screen.getByRole("dialog", { name: "Nueva organización" })).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Creando organización…" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));
    expect(props.onOpenChange).not.toHaveBeenCalled();
  });

  it("explica el límite del selector y busca entre todos los candidatos", () => {
    const props = makeProps({ isPending: false });
    render(<NuevaOrganizacionDialog {...props} />);
    expect(screen.getByRole("status")).toHaveTextContent("Mostrando 50 de 75 candidatos");
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar usuario" }), { target: { value: "usuario65" } });
    expect(screen.queryByText(/Mostrando 50 de/)).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("combobox", { name: /Administrador inicial/ }), { key: "ArrowDown" });
    expect(screen.getByRole("option", { name: "usuario65@example.invalid" })).toBeVisible();
  });

  it("NuevaOrganizacionDialog habilita Crear sólo con nombre y administrador y dispara callbacks de inputs", () => {
    const props = makeProps({ nombre: "   ", ownerUserId: "" });
    const { rerender } = render(<NuevaOrganizacionDialog {...props} />);
    expect(screen.getByRole("button", { name: "Crear" })).toBeDisabled();

    fireEvent.change(screen.getByPlaceholderText("Nombre de la empresa"), { target: { value: "Mi Org" } });
    expect(props.onNombreChange).toHaveBeenCalledWith("Mi Org");

    fireEvent.change(screen.getByPlaceholderText("RFC (opcional)"), { target: { value: "MOG010101AAA" } });
    expect(props.onRfcChange).toHaveBeenCalledWith("MOG010101AAA");

    rerender(<NuevaOrganizacionDialog {...props} nombre="Mi Org" ownerUserId="1" />);
    const crearHabilitado = screen.getByRole("button", { name: "Crear" });
    expect(crearHabilitado).toBeEnabled();
    fireEvent.click(crearHabilitado);
    expect(props.onCreate).toHaveBeenCalledTimes(1);
  });

  it("NuevaOrganizacionDialog limpia el filtro al cerrar y muestra ErrorStateInline con reintento si falla la consulta", () => {
    const props = makeProps();
    const { rerender } = render(<NuevaOrganizacionDialog {...props} />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar usuario" }), { target: { value: "usuario65" } });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    rerender(<NuevaOrganizacionDialog {...props} open={false} />);
    rerender(<NuevaOrganizacionDialog {...props} open={true} />);
    expect(screen.getByRole("status")).toHaveTextContent("Mostrando 50 de 75 candidatos");

    usuariosState.isError = true;
    rerender(<NuevaOrganizacionDialog {...props} open={true} />);
    expect(screen.getByText("No se pudieron consultar los administradores disponibles")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Crear" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /Reintentar/i }));
    expect(usuariosState.refetch).toHaveBeenCalledTimes(1);
  });
});
