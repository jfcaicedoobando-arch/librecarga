import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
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
      <output data-testid="frecuencia">{useWatch({ control: ctx.control, name: "frecuencia" })}</output>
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

  it("permite seleccionar la frecuencia", async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.click(within(await screen.findByRole("listbox")).getByRole("option", { name: "Semanal" }));
    expect(screen.getByTestId("frecuencia")).toHaveTextContent("Semanal");
  });

  it("NoMaritimoFields muestra y limpia error cuando la validez es inválida", () => {
    render(<Harness />);
    const input = screen.getByRole("textbox", { name: /Validez de la propuesta/i });

    fireEvent.change(input, { target: { value: "99/99/9999" } });
    fireEvent.blur(input);
    expect(screen.getByText("Fecha inválida. Usa DD/MM/AAAA.")).toBeVisible();

    fireEvent.change(input, { target: { value: "20/08/2099" } });
    fireEvent.blur(input);
    expect(screen.queryByText("Fecha inválida. Usa DD/MM/AAAA.")).not.toBeInTheDocument();
  });
});
