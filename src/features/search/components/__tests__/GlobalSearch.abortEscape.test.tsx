import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { GlobalSearch } from "../GlobalSearch";

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("@/lib/observability/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/hooks/shared/useRecentPages", () => ({ useRecentPages: () => ({ recents: [] }) }));
vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveRole: "admin" }) }));
vi.mock("@/services/observability", () => ({ trackNavEvent: vi.fn() }));

describe("GlobalSearch — abort de consultas obsoletas y cierre con Escape", () => {
  it("aborta la consulta previa y no deja colgado Buscando cuando responde fuera de orden", async () => {
    let resolverPrimera!: (v: unknown) => void;
    const primeraPromesa = new Promise((r) => { resolverPrimera = r; });
    const senales: AbortSignal[] = [];

    mocks.rpc
      .mockImplementationOnce(() => ({
        abortSignal: (s: AbortSignal) => { senales.push(s); return primeraPromesa; },
      }))
      .mockImplementationOnce(() => ({
        abortSignal: (s: AbortSignal) => {
          senales.push(s);
          return Promise.resolve({
            data: [{ id: "e11", label: "ELIMP00011", sublabel: "Cliente", tipo: "embarque", url: "/embarques/e11" }],
            error: null,
          });
        },
      }));

    render(<MemoryRouter><TooltipProvider><GlobalSearch /></TooltipProvider></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Abrir búsqueda global" }));
    const input = screen.getByRole("combobox", { name: "Buscar en LibreCarga" });

    fireEvent.change(input, { target: { value: "ELIMP0001" } });
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(1));

    fireEvent.change(input, { target: { value: "ELIMP00011" } });
    expect(await screen.findByRole("option", { name: /ELIMP00011/ })).toBeVisible();
    expect(senales[0]?.aborted).toBe(true);
    expect(screen.queryByTestId("global-search-cargando")).toBeNull();

    // Resolver la primera consulta tarde no debe sobrescribir resultados ni colgar carga.
    resolverPrimera({ data: [], error: null });
    await waitFor(() => expect(screen.queryByTestId("global-search-cargando")).toBeNull());
    expect(screen.getByRole("option", { name: /ELIMP00011/ })).toBeVisible();
  });

  it("cierra el diálogo Ctrl+K al presionar Escape en el campo de búsqueda incluso con tooltip presente", async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    render(<MemoryRouter><TooltipProvider><GlobalSearch /></TooltipProvider></MemoryRouter>);
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    const input = await screen.findByRole("combobox", { name: "Buscar en LibreCarga" });

    // Simular un Tooltip de Radix abierto en el DOM (usa data-radix-popper-content-wrapper).
    const tooltipWrapper = document.createElement("div");
    tooltipWrapper.setAttribute("data-radix-popper-content-wrapper", "");
    tooltipWrapper.innerHTML = '<span role="tooltip">Ayuda</span>';
    document.body.appendChild(tooltipWrapper);

    input.focus();
    fireEvent.keyDown(input, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("combobox", { name: "Buscar en LibreCarga" })).toBeNull());
    tooltipWrapper.remove();
  });
});
