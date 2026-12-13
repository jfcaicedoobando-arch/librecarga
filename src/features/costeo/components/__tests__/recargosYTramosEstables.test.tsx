import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TarifaRecargosEditor } from "../TarifaRecargosEditor";
import { TramosPesoEditor } from "@/features/costeo/tarifario/multimodo/TramosPesoEditor";
import type { TarifaRecargoInput } from "@/features/costeo/services/tarifas";
import type { TramoPesoCaptura } from "@/features/costeo/domain/tarifaMultimodo";

function RecargosHarness() {
  const [recargos, setRecargos] = useState<TarifaRecargoInput[]>([
    {
      concepto: "BL",
      monto: 50,
      lado: "origen",
      incluido_en_total: true,
      base: "por_embarque",
      ambito: "internacional",
      moneda: "USD",
      aplica_impuesto: false,
    },
    {
      concepto: "THC",
      monto: 120,
      lado: "origen",
      incluido_en_total: true,
      base: "por_unidad",
      ambito: "internacional",
      moneda: "USD",
      aplica_impuesto: false,
    },
  ]);
  return <TarifaRecargosEditor value={recargos} onChange={setRecargos} modo="Marítimo" moneda="USD" />;
}

function TramosHarness() {
  const [tramos, setTramos] = useState<TramoPesoCaptura[]>([
    { desde_kg: 45, precio: 10 },
    { desde_kg: 100, precio: 8 },
  ]);
  return <TramosPesoEditor moneda="USD" tramos={tramos} onChange={setTramos} />;
}

describe("costeo · claves estables y decimales en vivo", () => {
  it("preserva el mismo nodo MoneyInput y su texto en progreso al borrar el primer recargo", () => {
    render(<RecargosHarness />);
    const segundoMonto = screen.getByRole("textbox", { name: "Monto del recargo 2 en USD" });
    segundoMonto.focus();
    fireEvent.change(segundoMonto, { target: { value: "145." } });
    expect(segundoMonto).toHaveValue("145.");

    fireEvent.click(screen.getByRole("button", { name: "Quitar recargo 1" }));

    const sobreviviente = screen.getByRole("textbox", { name: "Monto del recargo 1 en USD" });
    expect(sobreviviente).toBe(segundoMonto);
    expect(sobreviviente).toHaveValue("145.");
  });

  it("permite capturar decimales como 12.05 en TramosPesoEditor y conserva el nodo al borrar el primer tramo", () => {
    render(<TramosHarness />);
    const segundoPrecio = screen.getByLabelText("Precio por kg, rango 2");
    for (const val of ["12", "12.", "12.0", "12.05"]) {
      fireEvent.change(segundoPrecio, { target: { value: val } });
      expect(segundoPrecio).toHaveValue(val);
    }

    fireEvent.change(segundoPrecio, { target: { value: "12." } });
    fireEvent.click(screen.getByRole("button", { name: "Quitar rango 1 (desde 45 kg)" }));

    const sobreviviente = screen.getByLabelText("Precio por kg, rango 1");
    expect(sobreviviente).toBe(segundoPrecio);
    expect(sobreviviente).toHaveValue("12.");
  });
});
