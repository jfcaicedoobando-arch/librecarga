import { describe, it, expect } from "vitest";
import { ajustarPuntajeVolumenVacio, parsePuntajeDetalle } from "../scoringCrm";
import { validarCortes, validarRegla } from "../reglasScoringCrm";
import { armarRegla, describirCondicion, FORMA_VACIA } from "../describirRegla";
import type { ReglaScoring } from "../reglasScoringCrm";

const base: ReglaScoring = {
  id: "r", objeto: "empresa", criterio: "Volumen", fuente: "propiedad", propiedad_id: "p",
  opcion_id: null, valor_texto: null, min: null, max: null, puntos: 10, orden: 1, activa: true,
};

describe("puntaje", () => {
  it("normaliza el detalle de la base", () => {
    expect(parsePuntajeDetalle({ puntaje: 65, letra: "B", desglose: [{ criterio: "Etapa", puntos: 15, maximo: 25 }], cerrada: false }))
      .toEqual({ puntaje: 65, letra: "B", cerrada: false, desglose: [{ criterio: "Etapa", puntos: 15, maximo: 25 }] });
    expect(parsePuntajeDetalle({ puntaje: null, letra: null, cerrada: true })?.letra).toBeNull();
    expect(parsePuntajeDetalle(null)).toBeNull();
    expect(parsePuntajeDetalle({ letra: "Z" })?.letra).toBeNull();
  });
  it("valida cortes", () => {
    expect(validarCortes(80, 50)).toBeNull();
    expect(validarCortes(50, 50)).toMatch(/menor/);
    expect(validarCortes(120, 50)).toMatch(/0 a 100/);
  });
  it("valida reglas", () => {
    expect(validarRegla(base)).toBeNull();
    expect(validarRegla({ ...base, criterio: " " })).toMatch(/criterio/);
    expect(validarRegla({ ...base, propiedad_id: null })).toMatch(/propiedad/);
    expect(validarRegla({ ...base, min: 10, max: 5 })).toMatch(/mínimo/);
    expect(validarRegla({ ...base, puntos: 101 })).toMatch(/0 a 100/);
    expect(validarRegla({ ...base, fuente: "etapa", propiedad_id: null, valor_texto: "" })).toMatch(/etapa/);
  });
  it("arma la regla desde el formulario", () => {
    const r = armarRegla({ ...FORMA_VACIA, criterio: "TEUs", propId: "p1", min: "3", max: "" }, { objeto: "empresa", orden: 2, conOpciones: false, conRango: true });
    expect(r).toMatchObject({ propiedad_id: "p1", opcion_id: null, min: 3, max: null, puntos: 10, orden: 2 });
    expect(armarRegla({ ...FORMA_VACIA, fuente: "etapa", etapa: "Calificado" }, { objeto: "oportunidad", orden: 1, conOpciones: false, conRango: false }))
      .toMatchObject({ propiedad_id: null, valor_texto: "Calificado" });
  });
  it("describe la condición en español", () => {
    expect(describirCondicion({ ...base, min: 250000, max: 1000000 })).toBe("250,000 a menos de 1,000,000");
    expect(describirCondicion({ ...base, min: 10 })).toBe("10 o más");
    expect(describirCondicion(base)).toBe("Capturado");
    expect(describirCondicion({ ...base, opcion_id: "o" }, "Marítimo")).toBe("Opción: Marítimo");
    expect(describirCondicion({ ...base, fuente: "etapa", valor_texto: "Calificado" })).toBe("Etapa = Calificado");
  });
  it("conserva tres decimales de precisión sin rellenar ceros en los límites", () => {
    expect(describirCondicion({ ...base, min: 1.2345, max: 2.5 })).toBe("1.235 a menos de 2.5");
    expect(describirCondicion({ ...base, min: 1 })).toBe("1 o más");
  });
  it("descuenta puntos de Volumen de importación USD cuando está vacío o en cero", () => {
    const baseDetalle = {
      puntaje: 40,
      letra: "C" as const,
      cerrada: false,
      desglose: [
        { criterio: "Volumen de importación USD", puntos: 10, maximo: 30 },
        { criterio: "País", puntos: 30, maximo: 30 },
      ],
    };
    const sinVol = ajustarPuntajeVolumenVacio(baseDetalle, null);
    expect(sinVol.puntaje).toBe(30);
    expect(sinVol.desglose[0].puntos).toBe(0);
    expect(ajustarPuntajeVolumenVacio(baseDetalle, 0).desglose[0].puntos).toBe(0);
    expect(ajustarPuntajeVolumenVacio(baseDetalle, 50000).desglose[0].puntos).toBe(10);
  });
});
