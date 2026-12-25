import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { SeccionEmbarquesSinAsignar } from "../SeccionEmbarquesSinAsignar";

const mocks = vi.hoisted(() => ({
  mutate: vi.fn(),
  embarques: [
    { id: "emb-1", expediente: "EXP-2026-001", cliente_nombre: "Importadora Norte" },
  ],
}));

vi.mock("@/features/comisiones/hooks", () => ({
  useEmbarquesSinVendedora: () => ({
    data: mocks.embarques,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useAsignarVendedoraEmbarque: () => ({
    mutate: mocks.mutate,
    isPending: false,
  }),
}));

describe("SeccionEmbarquesSinAsignar", () => {
  beforeEach(() => mocks.mutate.mockReset());

  it("lista embarques sin vendedora y asigna la seleccionada", async () => {
    render(<SeccionEmbarquesSinAsignar vendedoras={[{ id: "v-1", nombre: "Ana Pérez" }]} />);

    expect(screen.getByText("Embarques sin vendedora asignada (1)")).toBeInTheDocument();
    expect(screen.getByText("EXP-2026-001")).toBeInTheDocument();
    expect(screen.getByText("Importadora Norte")).toBeInTheDocument();

    const asignar = screen.getByRole("button", { name: "Asignar" });
    expect(asignar).toBeDisabled();

    fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: "Ana Pérez" }));
    expect(asignar).toBeEnabled();

    fireEvent.click(asignar);
    expect(mocks.mutate).toHaveBeenCalledWith({
      embarqueId: "emb-1",
      vendedoraId: "v-1",
      etiqueta: "EXP-2026-001 → Ana Pérez",
    });
  });
});
