import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ConceptoRowMXN } from "../conceptos/ConceptoRowMXN";
import { ConceptoRowUSD } from "../conceptos/ConceptoRowUSD";
import type { ConceptoVentaCotizacion } from "@/features/cotizacion/hooks";

vi.mock("../conceptos/ConceptoDescripcionSelector", () => ({
  ConceptoDescripcionSelector: () => <span>Concepto</span>,
}));
vi.mock("../conceptos/UnidadMedidaSelect", () => ({
  UnidadMedidaSelect: () => <span>Unidad</span>,
}));
vi.mock("../conceptos/TratamientoIvaFila", () => ({
  TratamientoIvaFila: () => <span>IVA</span>,
}));

describe("Ronda 7 · filas de conceptos", () => {
  it("ConceptoRowMXN y ConceptoRowUSD permiten eliminar cuando hay más de una fila", () => {
    const eliminarMxn = vi.fn();
    const eliminarUsd = vi.fn();
    const base: ConceptoVentaCotizacion = {
      descripcion: "Flete",
      unidad_medida: "servicio",
      cantidad: 1,
      precio_unitario: 100,
      moneda: "MXN",
      aplica_iva: false,
      total: 100,
      notas: "",
    };

    const { unmount } = render(
      <TooltipProvider>
        <ConceptoRowMXN
          concepto={base}
          index={0}
          total={2}
          actualizar={vi.fn()}
          eliminar={eliminarMxn}
          tasaIva={0.16}
        />
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Eliminar concepto" }));
    expect(eliminarMxn).toHaveBeenCalledWith(0);
    unmount();

    render(
      <TooltipProvider>
        <ConceptoRowUSD
          concepto={{ ...base, moneda: "USD" }}
          index={0}
          total={2}
          actualizar={vi.fn()}
          eliminar={eliminarUsd}
          tasaIva={0.16}
        />
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Eliminar concepto" }));
    expect(eliminarUsd).toHaveBeenCalledWith(0);
  });
});
