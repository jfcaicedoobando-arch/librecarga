import { render, screen } from "@testing-library/react";
import { FormProvider, useForm } from "react-hook-form";
import { describe, expect, it, vi } from "vitest";
import type { EmbarqueFormValues } from "@/features/embarques/hooks";
import { StepDatosRuta } from "../StepDatosRuta";

vi.mock("../stepDatosRuta/StepDatosRutaMaritimo", () => ({
  StepDatosRutaMaritimo: () => <div data-testid="ruta-maritimo" />,
}));
vi.mock("../stepDatosRuta/StepDatosRutaAereo", () => ({
  StepDatosRutaAereo: () => <div data-testid="ruta-aereo" />,
}));
vi.mock("../stepDatosRuta/StepDatosRutaTerrestre", () => ({
  StepDatosRutaTerrestre: () => <div data-testid="ruta-terrestre" />,
}));
vi.mock("../stepDatosRuta/StepDatosRutaFechas", () => ({
  StepDatosRutaFechas: () => <div data-testid="ruta-fechas" />,
}));

function renderRuta(modo: string) {
  function Form() {
    const form = useForm<EmbarqueFormValues>({
      defaultValues: { modo } as EmbarqueFormValues,
    });
    return (
      <FormProvider {...form}>
        <StepDatosRuta />
      </FormProvider>
    );
  }
  return render(<Form />);
}

describe("StepDatosRuta (OPS-H1)", () => {
  it("renderiza campos marítimos cuando modo es Multimodal", () => {
    renderRuta("Multimodal");
    expect(screen.getByTestId("ruta-maritimo")).toBeInTheDocument();
    expect(screen.queryByTestId("ruta-aereo")).toBeNull();
    expect(screen.queryByTestId("ruta-terrestre")).toBeNull();
  });

  it("no renderiza campos marítimos, aéreos ni terrestres cuando modo es Almacenaje", () => {
    renderRuta("Almacenaje");
    expect(screen.queryByTestId("ruta-maritimo")).toBeNull();
    expect(screen.queryByTestId("ruta-aereo")).toBeNull();
    expect(screen.queryByTestId("ruta-terrestre")).toBeNull();
    expect(screen.getByTestId("ruta-fechas")).toBeInTheDocument();
  });
});
