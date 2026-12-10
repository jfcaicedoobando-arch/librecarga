import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CoordinadorSelect } from "../CoordinadorSelect";

const directory = vi.hoisted(() => ({ error: false, retry: vi.fn() }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: {
      opciones: [
        { id: "coord-1", nombre: "Coordinador Uno", role: "coordinador_logistico" },
        { id: "gerente-1", nombre: "Gerente Uno", role: "gerente_operaciones" },
      ],
      nombres: new Map(),
    },
    isLoading: false, isError: directory.error, refetch: directory.retry,
  }),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/lib/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ organizationId: "org-1" }),
}));

vi.mock("@/lib/ui/appFeedback", () => ({
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
}));

const props = {
  value: null,
  label: "Coordinador logístico",
  editable: true,
  onGuardar: vi.fn(),
  onGuardado: vi.fn(),
};

describe("CoordinadorSelect", () => {
  it("mantiene el responsable y bloquea desasignar cuando falla el directorio", () => {
    directory.error = true;
    try {
      render(<CoordinadorSelect {...props} value="asignado" permitirVacio />);
      expect(screen.getByText("Responsable sin verificar")).toBeInTheDocument();
      expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /reintentar/i }));
      expect(directory.retry).toHaveBeenCalledOnce();
    } finally { directory.error = false; }
  });

  it("excluye gerentes cuando la asignación sólo admite coordinadores", () => {
    render(<CoordinadorSelect {...props} soloCoordinadores />);
    fireEvent.click(screen.getByRole("combobox"));

    expect(screen.getByRole("option", { name: "Coordinador Uno" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Gerente Uno" })).not.toBeInTheDocument();
  });

  it("conserva gerentes entre las opciones del handover", () => {
    render(<CoordinadorSelect {...props} />);
    fireEvent.click(screen.getByRole("combobox"));

    expect(screen.getByRole("option", { name: "Gerente Uno" })).toBeInTheDocument();
  });
});
