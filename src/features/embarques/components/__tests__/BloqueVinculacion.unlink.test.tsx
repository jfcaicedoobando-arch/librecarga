import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BloqueVinculacion } from "../secciones/BloqueVinculacion";

describe("BloqueVinculacion (OPS-M10)", () => {
  const cot = { id: "c1", folio: "COT-1", cliente_nombre: "ACME" } as Parameters<typeof BloqueVinculacion>[0]["cotizacionVinculada"];

  it("oculta el botón de desvincular cuando no se pasa onDesvincularCotizacion", () => {
    render(
      <BloqueVinculacion
        cotizacionesAceptadas={[]}
        cotizacionVinculada={cot}
        clienteId="cli-1"
        expedientesCliente={[]}
      />,
    );
    expect(screen.queryByRole("button", { name: "Desvincular cotización" })).toBeNull();
  });

  it("muestra el botón de desvincular cuando sí se pasa onDesvincularCotizacion", () => {
    render(
      <BloqueVinculacion
        cotizacionesAceptadas={[]}
        cotizacionVinculada={cot}
        onDesvincularCotizacion={vi.fn()}
        clienteId="cli-1"
        expedientesCliente={[]}
      />,
    );
    expect(screen.getByRole("button", { name: "Desvincular cotización" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Desvincular cotización" }));
  });
});
