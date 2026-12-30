import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import TabNavieras from "../TabNavieras";

const agregarMutate = vi.fn();
const toggleMutate = vi.fn();
const eliminarMutate = vi.fn();

const navieras = [
  { id: "n1", code: "MSK", name: "Maersk Line", activo: true, activoOrg: true },
  { id: "n2", code: "MSC", name: "Mediterranean Shipping", activo: true, activoOrg: false },
];

vi.mock("@/features/catalogos/hooks", () => ({
  useAllNavieras: () => ({
    data: navieras,
    isLoading: false,
    isError: false,
    error: null,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useAdminNavieras: () => ({
    agregarNaviera: { mutate: agregarMutate, isPending: false },
    toggleActivo: { mutate: toggleMutate, isPending: false },
    eliminarNaviera: { mutate: eliminarMutate, isPending: false },
  }),
}));

vi.mock("@/features/catalogos", () => ({
  NavieraFormDialog: ({ open, naviera }: { open: boolean; naviera: { name: string } | null }) =>
    open && <div role="dialog">{naviera?.name}</div>,
}));

vi.mock("@/hooks/shared", () => ({
  usePermissions: () => ({ isSuperAdmin: true }),
}));

vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveRole: "super_admin" }),
}));

describe("TabNavieras", () => {
  beforeEach(() => vi.clearAllMocks());

  it("abre la edición de la naviera elegida sin cambiar su visibilidad", () => {
    render(<TabNavieras />);
    fireEvent.click(screen.getByRole("button", { name: "Editar naviera Mediterranean Shipping" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Mediterranean Shipping");
    expect(toggleMutate).not.toHaveBeenCalled();
    expect(eliminarMutate).not.toHaveBeenCalled();
  });

  it("muestra código y nombre, filtra por búsqueda y permite agregar naviera", () => {
    render(<TabNavieras />);
    expect(screen.getByText("MSK")).toBeInTheDocument();
    expect(screen.getByText("Maersk Line")).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Buscar por código o nombre/i), {
      target: { value: "MSC" },
    });
    expect(screen.getByText("MSC")).toBeInTheDocument();
    expect(screen.queryByText("MSK")).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("MAERSK"), { target: { value: "cma" } });
    fireEvent.change(screen.getByPlaceholderText("Maersk Line"), { target: { value: "CMA CGM" } });
    fireEvent.click(screen.getByRole("button", { name: /Agregar/i }));
    expect(agregarMutate).toHaveBeenCalledWith(
      { code: "CMA", name: "CMA CGM" },
      expect.anything(),
    );
  });
});
