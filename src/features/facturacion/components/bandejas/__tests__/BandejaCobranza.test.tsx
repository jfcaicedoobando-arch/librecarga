import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { withNuqsTestingAdapter } from "nuqs/adapters/testing";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BandejaPorCobrar } from "../BandejaPorCobrar";
import { BandejaVencidas } from "../BandejaVencidas";

const { mobile, consulta } = vi.hoisted(() => ({ mobile: vi.fn(), consulta: vi.fn() }));
vi.mock("@/hooks/shared", () => ({ useIsMobile: mobile }));
vi.mock("@/features/facturacion/hooks/useCobranza", () => ({ useCobranzaFilas: consulta }));

describe.each([
  ["Vigente", BandejaPorCobrar, "faltan", "Vence"],
  ["Vencida", BandejaVencidas, "dias", "Venció"],
] as const)("Cobranza %s", (estatus, Bandeja, dias, etiqueta) => {
  function abrir(sort = "", movil = false, isError = false) {
    const Nuqs = withNuqsTestingAdapter({ hasMemory: true, searchParams: { sort, dir: "asc" } });
    const base = { estatus_cobranza: estatus, fecha_vencimiento: "2026-10-02" };
    const refetch = vi.fn();
    mobile.mockReturnValue(movil);
    consulta.mockReturnValue({ refetch, isError, isLoading: false, data: [
      { ...base, id: "b", numero: "B2", cliente_nombre: "Alfa", saldo: 30, moneda: "MXN", dias_vencido: 3 },
      { ...base, id: "c", numero: "C3", cliente_nombre: "Beta", saldo: 10, moneda: "EUR", dias_vencido: 2 },
      { ...base, id: "a", numero: "A1", cliente_nombre: "Zeta", saldo: 20, moneda: "USD", dias_vencido: 1 },
    ] });
    render(<MemoryRouter><Nuqs><TooltipProvider><Bandeja /></TooltipProvider></Nuqs></MemoryRouter>);
    return refetch;
  }

  it.each([
    ["numero", ["A1", "B2", "C3"]],
    ["cliente", ["B2", "C3", "A1"]],
    ["saldo", ["C3", "A1", "B2"]],
    [dias, ["A1", "C3", "B2"]],
  ] as const)("respeta el orden de la URL por %s", (columna, orden) => {
    abrir(columna);
    expect(screen.getAllByText(/^(A1|B2|C3)$/).map((n) => n.lastChild?.textContent)).toEqual(orden);
  });

  it("filtra por la moneda elegida desde el teclado", async () => {
    abrir();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Moneda" }), { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: "EUR" }));
    await waitFor(() => expect(screen.queryByText("B2")).toBeNull());
    expect(screen.getByText("C3")).toBeInTheDocument();
    expect(screen.queryByText("A1")).toBeNull();
  });

  it("conserva la fecha y el enlace móvil de cada factura", () => {
    abrir("", true);
    const enlace = screen.getByRole("link", { name: "Abrir factura C3" });
    expect(enlace).toHaveAttribute("href", "/facturacion/c");
    expect(enlace).toHaveTextContent(etiqueta + " 02/10/2026");
  });

  it("permite volver a consultar después de un error", () => {
    const refetch = abrir("", false, true);
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});
