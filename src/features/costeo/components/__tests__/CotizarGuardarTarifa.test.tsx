import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { CosteoTarifa } from "@/features/costeo/types";
import { CotizarGuardarTarifa } from "../CotizarGuardarTarifa";

vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveRole: "admin" }),
}));

vi.mock("@/features/cliente/hooks/useClientesEspeciales", () => ({
  useClientesEspeciales: () => ({ data: [{ id: "cli-1", nombre: "Cliente Especial SA" }] }),
}));

function RutaActual() {
  const loc = useLocation();
  return <div data-testid="ruta">{`${loc.pathname}${loc.search}`}</div>;
}

describe("CotizarGuardarTarifa", () => {
  it("habilita el botón tras elegir cliente especial y navega con tarifa y cliente", () => {
    const guardar = vi.fn((onGuardada: (t: CosteoTarifa) => void) => {
      onGuardada({ id: "tar-99" } as CosteoTarifa);
    });
    render(
      <MemoryRouter>
        <CotizarGuardarTarifa disabled={false} variasRutas={false} guardar={guardar} />
        <RutaActual />
      </MemoryRouter>,
    );

    const botonInicial = screen.getByRole("button", { name: "Cotizar y guardar tarifa" });
    expect(botonInicial).toBeDisabled();

    fireEvent.keyDown(screen.getByRole("combobox", { name: "Cliente especial" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: "Cliente Especial SA" }));
    const boton = screen.getByRole("button", { name: "Cotizar y guardar tarifa" });
    expect(boton).toBeEnabled();

    fireEvent.click(boton);
    expect(guardar).toHaveBeenCalledOnce();
    expect(screen.getByTestId("ruta")).toHaveTextContent("tarifa=tar-99");
    expect(screen.getByTestId("ruta")).toHaveTextContent("cliente=cli-1");
  });
});
