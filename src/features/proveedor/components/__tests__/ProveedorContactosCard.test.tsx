import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { ContactoProveedor } from "@/features/proveedor/domain/contactosProveedor";

const h = vi.hoisted(() => ({
  useProveedorContactos: vi.fn(),
  guardarMutate: vi.fn(),
  eliminarMutate: vi.fn(),
}));

vi.mock("@/hooks/shared", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/hooks/shared")>();
  return { ...mod, useIsMobile: () => true };
});

vi.mock("@/features/proveedor/hooks/useProveedorContactos", () => ({
  useProveedorContactos: h.useProveedorContactos,
  useGuardarContactoProveedor: () => ({ mutate: h.guardarMutate, isPending: false }),
  useEliminarContactoProveedor: () => ({ mutate: h.eliminarMutate, isPending: false }),
}));

vi.mock("../ContactoProveedorDialog", () => ({
  ContactoProveedorDialog: ({ open, contacto }: { open: boolean; contacto: ContactoProveedor | null }) =>
    open ? <div data-testid="contacto-dialog">{contacto?.nombre ?? "nuevo"}</div> : null,
}));

import { ProveedorContactosCard } from "../ProveedorContactosCard";

const contacto: ContactoProveedor = {
  id: "cp-1",
  proveedor_id: "p-1",
  nombre: "ana lopez",
  puesto: "Gerente",
  area: "Cobranza",
  email: "ana@prov.test",
  telefono: "5512345678",
  extension: "102",
  es_principal: true,
  notas: null,
  created_at: "2026-01-01T00:00:00Z",
};

describe("ProveedorContactosCard (vista móvil)", () => {
  beforeEach(() => {
    h.useProveedorContactos.mockReturnValue({
      data: [contacto],
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
      isFetching: false,
    });
    h.guardarMutate.mockReset();
    h.eliminarMutate.mockReset();
  });

  it("muestra tarjeta móvil con datos y permite abrir edición y confirmación de borrado", () => {
    render(
      <MemoryRouter>
        <ProveedorContactosCard proveedorId="p-1" organizationId="o-1" canEdit />
      </MemoryRouter>,
    );

    expect(screen.getByText("Ana Lopez")).toBeInTheDocument();
    expect(screen.getByText("Principal")).toBeInTheDocument();
    expect(screen.getByText("Gerente · Cobranza")).toBeInTheDocument();
    expect(screen.getByText("ana@prov.test")).toBeInTheDocument();
    expect(screen.getByText(/5512345678 ext\. 102/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Editar contacto ana lopez/i }));
    expect(screen.getByTestId("contacto-dialog")).toHaveTextContent("ana lopez");

    fireEvent.click(screen.getByRole("button", { name: /Eliminar contacto ana lopez/i }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("ana lopez");
  });
});
