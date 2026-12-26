import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AutorizacionCotizacion } from "../autorizacion/AutorizacionCotizacion";

vi.mock("@/features/configuracion/hooks/useMargenMinimo", () => ({
  useMargenMinimo: () => 15,
}));
vi.mock("@/features/cotizacion/hooks/useAutorizacionCotizacion", () => ({
  useAutorizacionCotizacion: () => ({
    solicitar: { mutate: vi.fn(), isPending: false },
    autorizar: { mutate: vi.fn(), isPending: false },
  }),
}));

describe("Ronda 6 · cobertura cotizacion", () => {
  it("AutorizacionCotizacion alterna tabIndex en el wrapper del botón Autorizar según motivo", () => {
    render(
      <TooltipProvider>
        <AutorizacionCotizacion
          cotizacionId="cot-1"
          estado="Borrador"
          autorizadaAt={null}
          solicitadaAt={null}
          margenAutorizado={null}
          margenActual={10}
          puedeSolicitar={false}
          puedeAutorizar
          tieneTotal
        />
      </TooltipProvider>,
    );

    const btn = screen.getByRole("button", { name: "Autorizar" });
    expect(btn).toBeDisabled();
    expect(btn.parentElement).toHaveAttribute("tabindex", "0");

    const campo = screen.getByRole("textbox");
    fireEvent.change(campo, { target: { value: "Justificación suficiente para autorizar margen." } });
    expect(btn).toBeEnabled();
    expect(btn.parentElement).not.toHaveAttribute("tabindex");
  });
});
