import { expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createWrapper } from "@/test/utils/queryWrapper";
import AgenteInicio from "../AgenteInicio";
import AgenteEmbarques from "../AgenteEmbarques";

const { lista, contar } = vi.hoisted(() => ({ lista: vi.fn(), contar: vi.fn() }));
vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "agente" }, loading: false }) }));
vi.mock("@/features/portal-agente/services", () => ({
  fetchAgenteContext: async () => ({ agenteNombre: "Naviera" }),
  fetchAgenteTarifas: async () => [],
  fetchAgenteEmbarques: lista,
  contarEmbarquesActivos: contar,
}));

it("Inicio obtiene el total de activos sin descargar el historial", async () => {
  contar.mockResolvedValue(123);
  render(<MemoryRouter><AgenteInicio /></MemoryRouter>, { wrapper: createWrapper() });
  expect(await screen.findByText("123")).toBeInTheDocument();
  expect(lista).not.toHaveBeenCalled();
});

it("usa una fila testigo, permite retroceder y separa la caché del historial", async ({ onTestFinished }) => {
  const filas = Array.from({ length: 51 }, (_, i) => ({
    id: String(i), expediente: "EXP-" + i, modo: "Marítimo", tipo: "Importación",
    estado: "Confirmado", fecha_llegada_real: null, etd: null, eta: null,
    bl_master: "BL-" + i, puerto_origen: "Shanghái", puerto_destino: "Manzanillo",
  }));
  lista.mockImplementation(async (pagina?: number) => pagina === 1 ? filas.slice(50) : filas);
  // Se necesita conservar la primera página cuando queda sin observadores.
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 60_000 } } });
  onTestFinished(() => cliente.clear());
  render(<QueryClientProvider client={cliente}><MemoryRouter><AgenteEmbarques /></MemoryRouter></QueryClientProvider>);
  const pulsar = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  await screen.findByText(/Página 1 · Orden/);
  expect(screen.queryByText("EXP-50")).toBeNull();
  pulsar("Siguiente");
  expect(await screen.findByText("EXP-50")).toBeVisible();
  expect(screen.getByRole("button", { name: "Siguiente" })).toBeDisabled();
  pulsar("Anterior");
  await screen.findByText(/Página 1 · Orden/);
  expect(lista).toHaveBeenCalledTimes(2);
  pulsar("Ver historial completo");
  await waitFor(() => expect(lista).toHaveBeenCalledWith(undefined, ""));
  pulsar("Volver a páginas");
  expect(screen.getByRole("button", { name: "Anterior" })).toBeDisabled();
});
