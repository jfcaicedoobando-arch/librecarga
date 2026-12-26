/**
 * A11Y-NEW-07 — ETD y ETA deben tener nombre accesible ligado a su etiqueta.
 */
import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useForm, FormProvider } from "react-hook-form";
import type { EmbarqueFormValues } from "@/features/embarques/hooks";
import { StepDatosRutaFechas } from "../StepDatosRutaFechas";

function Wrapper() {
  // SAFE-CAST: el step sólo usa etd/eta del contexto del wizard.
  const methods = useForm<EmbarqueFormValues>({
    defaultValues: { etd: "2026-01-10", eta: "2026-02-10" } as EmbarqueFormValues,
  });
  const errors: Record<string, string> = {};
  if (methods.formState.errors.etd?.message) errors.etd = methods.formState.errors.etd.message;
  if (methods.formState.errors.eta?.message) errors.eta = methods.formState.errors.eta.message;
  return (
    <FormProvider {...methods}>
      <StepDatosRutaFechas errors={errors} />
    </FormProvider>
  );
}

describe("StepDatosRutaFechas · accesibilidad", () => {
  it("ETD y ETA se alcanzan por su etiqueta", () => {
    render(<Wrapper />);
    expect(screen.getByLabelText(/ETD \(Fecha Salida\)/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/ETA \(Fecha Llegada Estimada\)/i)).toBeInTheDocument();
  });

  it("marca y limpia errores RHF cuando ETD o ETA tienen texto inválido", () => {
    render(<Wrapper />);
    const etd = screen.getByLabelText(/ETD \(Fecha Salida\)/i);
    const eta = screen.getByLabelText(/ETA \(Fecha Llegada Estimada\)/i);
    fireEvent.change(etd, { target: { value: "99/99/9999" } });
    fireEvent.blur(etd);
    expect(etd).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(etd, { target: { value: "10/01/2026" } });
    fireEvent.blur(etd);
    expect(etd).not.toHaveAttribute("aria-invalid");
    fireEvent.change(eta, { target: { value: "99/99/9999" } });
    fireEvent.blur(eta);
    expect(eta).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(eta, { target: { value: "10/02/2026" } });
    fireEvent.blur(eta);
    expect(eta).not.toHaveAttribute("aria-invalid");
  });
});
