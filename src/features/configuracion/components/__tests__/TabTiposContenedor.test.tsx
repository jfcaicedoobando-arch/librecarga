import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import TabTiposContenedor from "../TabTiposContenedor";

const agregarMutate = vi.fn();
const toggleMutate = vi.fn();
const eliminarMutate = vi.fn();

const tipos = [
  { id: "t1", code: "40HC", name: "40' High Cube", activo: true, activoOrg: true },
  { id: "t2", code: "20GP", name: "20' General Purpose", activo: true, activoOrg: false },
];

vi.mock("@/features/catalogos/hooks", () => ({
  useAllTiposContenedor: () => ({
    data: tipos,
    isLoading: false,
    isError: false,
    error: null,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useAdminTiposContenedor: () => ({
    agregarTipo: { mutate: agregarMutate, isPending: false },
    toggleActivo: { mutate: toggleMutate, isPending: false },
    eliminarTipo: { mutate: eliminarMutate, isPending: false },
  }),
}));

vi.mock("@/hooks/shared", () => ({
  usePermissions: () => ({ isSuperAdmin: true }),
}));

vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveRole: "super_admin" }),
}));

describe("TabTiposContenedor", () => {
  beforeEach(() => vi.clearAllMocks());

  it("muestra código y nombre, filtra y permite agregar tipo de contenedor", () => {
    render(<TabTiposContenedor />);
    expect(screen.getByText("40HC")).toBeInTheDocument();
    expect(screen.getByText("40' High Cube")).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Buscar por código o nombre/i), {
      target: { value: "20GP" },
    });
    expect(screen.getByText("20GP")).toBeInTheDocument();
    expect(screen.queryByText("40HC")).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("40HC"), { target: { value: "40rf" } });
    fireEvent.change(screen.getByPlaceholderText("40' High Cube"), { target: { value: "40' Reefer" } });
    fireEvent.click(screen.getByRole("button", { name: /Agregar/i }));
    expect(agregarMutate).toHaveBeenCalledWith(
      { code: "40RF", name: "40' Reefer" },
      expect.anything(),
    );
  });
});
