import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { Tables } from "@/types/db";
import TablaContactos from "../TablaContactos";

const contactoBase: Tables<"contactos_cliente"> = {
  id: "c1",
  cliente_id: "cli-1",
  organization_id: "org-1",
  nombre: "acme exports",
  tipo: "Exportador",
  pais: "mexico",
  ciudad: "monterrey",
  contacto: "juan perez",
  email: "juan@acme.test",
  telefono: "8110000000",
  direccion: "",
  rfc: "",
  deleted_by: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  deleted_at: null,
};

describe("TablaContactos", () => {
  it("renderiza lugar, persona de contacto, email y acciones de edición/borrado", () => {
    const onAdd = vi.fn();
    const onEdit = vi.fn();
    const onDelete = vi.fn();

    render(
      <MemoryRouter>
        <TablaContactos
          contactos={[contactoBase]}
          isLoading={false}
          error={null}
          onRetry={vi.fn()}
          isFetching={false}
          canEdit
          onAdd={onAdd}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Exportador")).toBeInTheDocument();
    expect(screen.getByText(/México, Monterrey/i)).toBeInTheDocument();
    expect(screen.getByText("Juan Perez")).toBeInTheDocument();
    expect(screen.getByText("juan@acme.test")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Editar contacto acme exports/i }));
    expect(onEdit).toHaveBeenCalledWith(contactoBase);

    fireEvent.click(screen.getByRole("button", { name: /Eliminar contacto acme exports/i }));
    expect(onDelete).toHaveBeenCalledWith("c1");
  });
});
