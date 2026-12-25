import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useForm, useWatch } from "react-hook-form";
import type { CotizacionFormValues } from "@/features/cotizacion/hooks";
import NoMaritimoFields from "../NoMaritimoFields";

function Harness() {
  const ctx = useForm<CotizacionFormValues>({
    defaultValues: {
      tiempoTransitoDias: undefined,
      frecuencia: "",
      rutaTexto: "",
      validezPropuesta: undefined,
      seguro: false,
      valorSeguroUsd: 0,
      overrides: {},
    } as unknown as CotizacionFormValues,
  });
  const validez = useWatch({ control: ctx.control, name: "validezPropuesta" });
  return (
    <>
      <NoMaritimoFields
        ctx={ctx}
        tarifaCtx={{ tieneTarifa: false, hasTransito: false } as never}
        tarifaHasta={null}
      />
      <output data-testid="validez">
        {validez instanceof Date ? validez.toISOString().slice(0, 10) : "none"}
      </output>
    </>
  );
}

describe("NoMaritimoFields", () => {
  it("actualiza y limpia la validez de la propuesta", () => {
    render(<Harness />);
    const input = screen.getByRole("textbox", { name: /Validez de la propuesta/i });

    fireEvent.change(input, { target: { value: "20/08/2099" } });
    expect(screen.getByTestId("validez")).toHaveTextContent("2099-08-20");

    fireEvent.change(input, { target: { value: "" } });
    expect(screen.getByTestId("validez")).toHaveTextContent("none");
  });
});
