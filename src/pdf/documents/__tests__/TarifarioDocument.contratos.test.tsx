import { it, expect } from "vitest";
import { render } from "@testing-library/react";
import { makeCotizacionRow } from "@/test/fixtures/cotizacionFactory";
import { TarifarioDocument } from "../TarifarioDocument";

it("el tarifario conserva presentación, unidad, ruta y notas de cada tarifa", () => {
  const cotizacion = makeCotizacionRow({
    created_at: "2026-11-20T05:00:00Z",
    notas: "Condiciones públicas\n[interno] Margen bajo",
    tarifas_informativas: [{
      id: "prueba", modo: "Terrestre", modalidad_equipo: "Porta Contenedor",
      origen: "Manzanillo", punto_intermedio: "Colima", destino: "León",
      unidad_medida: "Viaje", precio: 540, moneda: "MXN", notas: "Maniobra incluida\n[interno] Costo real",
    }],
  });
  const texto = render(<TarifarioDocument cotizacion={cotizacion} />).container.textContent;
  expect(texto).toContain("Manzanillo - Colima - León");
  expect(texto).toContain("Viaje");
  expect(texto).toContain("540");
  expect(texto).toContain("Maniobra incluida");
  expect(texto).toContain("Condiciones públicas");
  expect(texto).not.toContain("Margen bajo");
  expect(texto).not.toContain("Costo real");
});
