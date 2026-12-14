import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import { SeccionContenedoresReadonly } from "../SeccionContenedoresReadonly";

vi.mock("@/features/embarques/hooks", () => ({
  useContenedoresEmbarque: () => ({
    data: [
      { id: "1", numero_contenedor: "A1", tipo_contenedor: "40HC", peso_kg: 120 },
      { id: "2", numero_contenedor: "  ", tipo_contenedor: "40HC" },
    ],
  }),
}));
vi.mock("@/features/catalogos/hooks", () => ({ useTiposContenedor: () => ({ data: [] }) }));
vi.mock("@/features/embarques/hooks/useNavegacionEdicionEmbarque", () => ({
  useDestinoEdicionEmbarque: () => ({ to: "/editar" }),
}));
vi.mock("@/components/shared/DataTable", () => ({ DataTable: () => null, defineColumns: (c: unknown) => c }));

it("cuenta contenedores capturados y muestra los pendientes por separado", () => {
  render(<MemoryRouter><SeccionContenedoresReadonly embarqueId="emb" /></MemoryRouter>);
  expect(screen.getByText("Contenedores (1)")).toBeInTheDocument();
  expect(screen.getByText("Contenedor pendiente de captura")).toBeInTheDocument();
});
