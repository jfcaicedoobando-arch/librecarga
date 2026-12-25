import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { TabCategorias } from "../TabCategorias";

const { useCategorias, seed, isMobile } = vi.hoisted(() => ({
  useCategorias: vi.fn(),
  seed: vi.fn(),
  isMobile: { value: false },
}));
vi.mock("@/hooks/shared", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useIsMobile: () => isMobile.value,
}));
vi.mock("@/features/presupuesto/hooks", () => ({
  usePresupuestoCategorias: useCategorias,
  useEliminarCategoriaPresupuesto: () => ({}),
  useCrearCategoriaPresupuesto: () => ({}),
  useActualizarCategoriaPresupuesto: () => ({}),
}));
vi.mock("@/features/presupuesto/services", () => ({ seedCategoriasDefault: seed }));
vi.mock("@/lib/contexts/OrganizationContext", () => ({ useOrganization: () => ({ organizationId: "org-qa" }) }));

describe("configuración de categorías presupuestales", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isMobile.value = false;
  });

  it("identifica el tipo contable obligatorio y anuncia la ayuda de la opción seleccionada", async () => {
    useCategorias.mockReturnValue({ isSuccess: true, data: [] });
    render(<TabCategorias />);
    fireEvent.click(screen.getByRole("button", { name: "Nueva" }));

    const tipo = screen.getByRole("combobox", { name: /Tipo contable/ });
    expect(tipo).toHaveAttribute("aria-required", "true");
    expect(tipo).toHaveAccessibleDescription(/Renta, nómina admin/);
    fireEvent.keyDown(tipo, { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: "Gastos de venta" }));
    expect(tipo).toHaveAccessibleDescription(/Comisiones de vendedor/);
  });

  it("ofrece categorías por defecto sólo después de una respuesta vacía confirmada", () => {
    const refetch = vi.fn();
    const crear = { name: "Crear 6 categorías por defecto" };
    useCategorias.mockReturnValue({ isSuccess: false, isError: false, isFetching: true, refetch });
    const { rerender } = render(<TabCategorias />);
    expect(screen.queryByRole("button", crear)).not.toBeInTheDocument();

    useCategorias.mockReturnValue({ isSuccess: false, isError: true, isFetching: false, refetch });
    rerender(<TabCategorias />);
    expect(screen.getByRole("alert")).toHaveTextContent("No pudimos cargar las categorías");
    expect(screen.queryByRole("button", crear)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(refetch).toHaveBeenCalledOnce();

    useCategorias.mockReturnValue({ isSuccess: true, isError: false, isFetching: false, data: [], refetch });
    rerender(<TabCategorias />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", crear)).toBeEnabled();
    expect(seed).not.toHaveBeenCalled();
  });

  it("en móvil renderiza tarjeta y permite abrir editar y eliminar", () => {
    isMobile.value = true;
    useCategorias.mockReturnValue({
      isSuccess: true,
      isError: false,
      data: [{ id: "cat-1", nombre: "Renta", tipo_contable: "Administracion", orden: 2, activa: true }],
    });
    render(<MemoryRouter><TabCategorias /></MemoryRouter>);
    expect(document.querySelector("table")).toBeNull();
    expect(screen.getByText("Renta")).toBeInTheDocument();
    expect(screen.getByText("Orden: 2")).toBeInTheDocument();
    expect(screen.getByText("Activa")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Editar categoría Renta" }));
    expect(screen.getByRole("dialog", { name: /Editar categoría/ })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("dialog", { name: /Editar categoría/ }), { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: "Eliminar categoría Renta" }));
    expect(screen.getByRole("alertdialog", { name: "Eliminar categoría" })).toBeInTheDocument();
  });
});
