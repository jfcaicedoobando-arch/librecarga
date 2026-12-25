import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import TabPuertos from "../TabPuertos";

const agregarMutate = vi.fn();
const toggleMutate = vi.fn();
const eliminarMutate = vi.fn();

const puertos = [
  { id: "p1", code: "MXZLO", name: "Manzanillo", country: "México", activo: true, activoOrg: true },
  { id: "p2", code: "CNSHA", name: "Shanghai", country: "China", activo: true, activoOrg: false },
];

vi.mock("@/features/catalogos/hooks", () => ({
  useAllPuertos: () => ({
    data: puertos,
    isLoading: false,
    isError: false,
    error: null,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useAdminPuertos: () => ({
    agregarPuerto: { mutate: agregarMutate, isPending: false },
    toggleActivo: { mutate: toggleMutate, isPending: false },
    eliminarPuerto: { mutate: eliminarMutate, isPending: false },
  }),
}));

vi.mock("@/hooks/shared", () => ({
  usePermissions: () => ({ isSuperAdmin: true }),
}));

vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveRole: "super_admin" }),
}));

describe("TabPuertos", () => {
  beforeEach(() => vi.clearAllMocks());

  it("muestra código, nombre y país, filtra y permite agregar puerto", () => {
    render(<TabPuertos />);
    expect(screen.getByText("MXZLO")).toBeInTheDocument();
    expect(screen.getByText("Manzanillo")).toBeInTheDocument();
    expect(screen.getByText("México")).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Buscar por código, nombre o país/i), {
      target: { value: "China" },
    });
    expect(screen.getByText("CNSHA")).toBeInTheDocument();
    expect(screen.queryByText("MXZLO")).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("MXZLO"), { target: { value: "mxlzc" } });
    fireEvent.change(screen.getByPlaceholderText("Manzanillo"), { target: { value: "Lázaro Cárdenas" } });
    fireEvent.change(screen.getByPlaceholderText("México"), { target: { value: "México" } });
    fireEvent.click(screen.getByRole("button", { name: /Agregar/i }));
    expect(agregarMutate).toHaveBeenCalledWith(
      { code: "MXLZC", name: "Lázaro Cárdenas", country: "México" },
      expect.anything(),
    );
  });
});
