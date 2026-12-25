import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import CrmPropiedades from "../Propiedades";

const perms = vi.hoisted(() => ({ isSuperAdmin: true }));

vi.mock("@/hooks/shared", () => ({
  useDocumentTitle: vi.fn(),
  usePermissions: () => perms,
}));

vi.mock("@/features/crm/components/propiedades/ListaPropiedadesAdmin", () => ({
  ListaPropiedadesAdmin: ({ objeto }: { objeto: string }) => <div>Lista {objeto}</div>,
}));

describe("CrmPropiedades", () => {
  it("muestra pestañas por objeto para super_admin y permite cambiar de pestaña", () => {
    perms.isSuperAdmin = true;
    render(<CrmPropiedades />);

    expect(screen.getByRole("tab", { name: "Empresas" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Contactos" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Oportunidades" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Actividades" })).toBeInTheDocument();
    expect(screen.getByText("Lista empresa")).toBeVisible();

    const contactosTab = screen.getByRole("tab", { name: "Contactos" });
    fireEvent.mouseDown(contactosTab, { button: 0 });
    fireEvent.click(contactosTab);
    expect(screen.getByText("Lista contacto")).toBeVisible();
  });

  it("restringe el acceso a quien no es super_admin", () => {
    perms.isSuperAdmin = false;
    render(<CrmPropiedades />);
    expect(screen.getByText(/Solo el súper administrador puede configurar propiedades/i)).toBeInTheDocument();
  });
});
