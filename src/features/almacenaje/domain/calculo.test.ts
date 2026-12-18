import { describe, expect, it } from "vitest";
import { diasEstadia, periodosCobro, totalEstadia } from "./calculo";

describe("cálculo de almacenaje", () => {
  it("cuenta ingreso y salida como días cobrables", () => {
    expect(diasEstadia("2027-01-01", "2027-01-01")).toBe(1);
    expect(diasEstadia("2027-01-01", "2027-01-10")).toBe(10);
    expect(diasEstadia("2028-02-28", "2028-03-01")).toBe(3);
    expect(diasEstadia("2027-12-31", "2028-01-01")).toBe(2);
  });

  it("cobra semanas y periodos de 30 días iniciados", () => {
    expect(periodosCobro(8, "Semanal")).toBe(2);
    expect(periodosCobro(31, "Mensual")).toBe(2);
    expect(periodosCobro(30, "Mensual")).toBe(1);
  });

  it("aplica el mínimo y redondea el importe final", () => {
    expect(totalEstadia({ dias: 8, periodicidad: "Semanal", cantidadUnidades: 2, tarifa: 100, minimo: 150 })).toBe(400);
    expect(totalEstadia({ dias: 1, periodicidad: "Diaria", cantidadUnidades: 1, tarifa: 10.075, minimo: 0 })).toBe(10.08);
    expect(totalEstadia({ dias: 1, periodicidad: "Diaria", cantidadUnidades: 1, tarifa: 20, minimo: 100 })).toBe(100);
  });

  it("rechaza fechas invertidas o incompletas", () => {
    expect(diasEstadia("2027-01-10", "2027-01-01")).toBe(0);
    expect(diasEstadia("", "2027-01-01")).toBe(0);
    expect(diasEstadia("2027-01-01", "2027-01-02T12:00:00Z")).toBe(0);
  });
});
