import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import type { TarifaInformativa } from "@/features/cotizacion/types";
import SeccionTarifasInformativas from "../SeccionTarifasInformativas";

function Harness() {
  const [tarifas, setTarifas] = useState<TarifaInformativa[]>([
    {
      id: "t1",
      modo: "Terrestre",
      modalidad_equipo: "Porta Contenedor",
      origen: "Manzanillo",
      punto_intermedio: "GDL",
      destino: "CDMX",
      unidad_medida: "Viaje",
      precio: 15000,
      moneda: "MXN",
      notas: "Inicial",
    },
  ]);
  return <SeccionTarifasInformativas tarifas={tarifas} onChange={setTarifas} />;
}

describe("SeccionTarifasInformativas", () => {
  it("permite editar origen, carga/descarga, destino y notas con etiquetas asociadas", () => {
    render(<Harness />);
    const origen = screen.getByLabelText("Origen de la tarifa 1");
    const intermedio = screen.getByLabelText("Carga/Descarga de la tarifa 1");
    const destino = screen.getByLabelText("Destino de la tarifa 1");
    const notas = screen.getByLabelText("Notas de la tarifa 1");

    expect(origen).toHaveAttribute("id", "tarifa-t1-origen");
    expect(intermedio).toHaveAttribute("id", "tarifa-t1-intermedio");
    expect(destino).toHaveAttribute("id", "tarifa-t1-destino");
    expect(notas).toHaveAttribute("id", "tarifa-t1-notas");

    fireEvent.change(origen, { target: { value: "Veracruz" } });
    fireEvent.change(intermedio, { target: { value: "Puebla" } });
    fireEvent.change(destino, { target: { value: "Monterrey" } });
    fireEvent.change(notas, { target: { value: "Actualizada" } });

    expect(origen).toHaveValue("Veracruz");
    expect(intermedio).toHaveValue("Puebla");
    expect(destino).toHaveValue("Monterrey");
    expect(notas).toHaveValue("Actualizada");
  });

  it("permite cambiar la modalidad de equipo en tarifa terrestre", async () => {
    render(<Harness />);
    const modalidad = screen.getByRole("combobox", { name: "Modalidad de la tarifa 1" });
    fireEvent.click(modalidad);
    const options = within(await screen.findByRole("listbox")).getAllByRole("option");
    const target = options.find((opt) => opt.textContent !== "Porta Contenedor");
    expect(target).toBeDefined();
    fireEvent.click(target!);
    expect(modalidad).toHaveTextContent(target!.textContent ?? "");
  });
});
