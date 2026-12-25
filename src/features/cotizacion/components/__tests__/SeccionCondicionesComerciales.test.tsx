import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import type { CotizacionFormValues } from "@/features/cotizacion/hooks";
import SeccionCondicionesComerciales from "../SeccionCondicionesComerciales";

vi.mock("@/features/cotizacion/hooks/useTarifaVinculada", () => ({
  useTarifaVinculada: () => ({ data: { vigente_hasta: "2099-12-31" } }),
}));

function Harness() {
  const form = useForm<CotizacionFormValues>({
    defaultValues: {
      tarifaId: "t-1",
      validezPropuesta: undefined,
      seguro: false,
      rutaTexto: "Shanghai → Manzanillo",
      tipoEmbarque: "FCL",
      overrides: {},
    } as unknown as CotizacionFormValues,
  });
  const validez = useWatch({ control: form.control, name: "validezPropuesta" });
  return (
    <FormProvider {...form}>
      <SeccionCondicionesComerciales />
      <output data-testid="validez">
        {validez instanceof Date ? validez.toISOString().slice(0, 10) : "none"}
      </output>
    </FormProvider>
  );
}

describe("SeccionCondicionesComerciales", () => {
  it("permite capturar y limpiar la validez de la propuesta con tarifa vinculada", () => {
    render(<Harness />);
    const input = screen.getByRole("textbox", { name: /Validez de la propuesta/i });
    expect(input).toBeEnabled();

    fireEvent.change(input, { target: { value: "15/06/2099" } });
    expect(screen.getByTestId("validez")).toHaveTextContent("2099-06-15");

    fireEvent.change(input, { target: { value: "" } });
    expect(screen.getByTestId("validez")).toHaveTextContent("none");
  });
});
