import { fireEvent, render, screen } from "@testing-library/react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { describe, expect, it } from "vitest";
import type { CotizacionFormValues } from "@/features/cotizacion/types";
import TarifaResumenHeredadoEditMode from "../TarifaResumenHeredadoEditMode";

function Harness({ tipoEmbarque }: { tipoEmbarque: "FCL" | "LCL" }) {
  const form = useForm<CotizacionFormValues>({
    defaultValues: {
      tiempoTransitoDias: 12,
      frecuencia: "Semanal",
      diasLibresDestino: 7,
      diasAlmacenaje: 5,
      cartaGarantia: true,
    } as unknown as CotizacionFormValues,
  });
  const [transito, frecuencia, diasLibres, diasAlmacenaje] = useWatch({
    control: form.control,
    name: ["tiempoTransitoDias", "frecuencia", "diasLibresDestino", "diasAlmacenaje"],
  });
  return (
    <FormProvider {...form}>
      <TarifaResumenHeredadoEditMode
        form={form}
        tipoEmbarque={tipoEmbarque}
        transito={transito}
        frecuencia={frecuencia}
        diasLibres={diasLibres}
        diasAlmacenaje={diasAlmacenaje}
        override={{}}
      />
    </FormProvider>
  );
}

describe("TarifaResumenHeredadoEditMode", () => {
  it("enlaza etiquetas FCL y permite editar tránsito y días libres", () => {
    render(<Harness tipoEmbarque="FCL" />);
    const transito = screen.getByLabelText("Tiempo de tránsito en días");
    expect(transito).toHaveValue(12);
    fireEvent.change(transito, { target: { value: "15" } });
    expect(transito).toHaveValue(15);
    expect(screen.getByLabelText("Días libres en destino")).toHaveValue(7);
    expect(screen.getByText("Carta garantía")).toBeVisible();
  });

  it("muestra días libres de almacenaje en modo LCL", () => {
    render(<Harness tipoEmbarque="LCL" />);
    expect(screen.getByLabelText("Días libres de almacenaje")).toHaveValue(5);
  });
});
