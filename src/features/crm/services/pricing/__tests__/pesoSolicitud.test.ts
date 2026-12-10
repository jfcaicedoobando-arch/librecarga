import { describe, expect, it } from "vitest";
import { leerPesoSolicitud, errorPesoSolicitud } from "@/lib/medidas/pesoSolicitud";
import { pesoEnKg } from "../medidasAereo";
import { pesoMedidaWM } from "../modoPricing";
import { camposFaltantesSolicitud } from "../camposObligatorios";
import { camposFaltantesSolicitud as faltantesBorrador, mensajeErrorPricing } from "../tiposPricing";

describe("RC-002 captura de peso sin suponer unidades ni separadores", () => {
  it.each([["2,5", 2.5], ["2.500", 2.5], ["2500", 2500], ["1,234.5", 1234.5], [" 1,234,567 ", 1234567], [".5", 0.5]] as const)(
    "interpreta %s en la captura y el peso aéreo", (valor, kg) => {
      expect(leerPesoSolicitud(valor)).toBe(kg);
      expect(errorPesoSolicitud(valor)).toBeUndefined();
      expect(pesoEnKg(valor, "kg")).toBe(kg);
    },
  );

  it.each(["2,500", "1,23.45", "10..0", "-12", "0", "0.00", "a confirmar", "Infinity", "1e6", "1".repeat(301)])(
    "requiere corrección explícita para %s", (peso) => {
      const error = errorPesoSolicitud(peso);
      expect(error).toBeTruthy();
      expect(camposFaltantesSolicitud({ peso })).toContain(error);
      expect(faltantesBorrador({ peso })).toContain(error);
      expect(pesoEnKg(peso, "kg")).toBeNull();
      expect(pesoMedidaWM(peso, "kg", 1)).toBeNull();
    },
  );

  it("mantiene la conversión de unidades y el mensaje del servicio", () => {
    expect(pesoEnKg("2,5", "t")).toBe(2500);
    expect(pesoEnKg("2,5", "lb")).toBeCloseTo(1.13398);
    expect(pesoMedidaWM("2,5", "t", 1)).toBe(2.5);
    expect(mensajeErrorPricing({ message: "LC_PRICING_PESO_INVALIDO: peso" })).toMatch(/peso positivo/);
  });
});
