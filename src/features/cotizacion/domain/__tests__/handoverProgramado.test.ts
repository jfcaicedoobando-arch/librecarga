import { describe, expect, it } from "vitest";
import { colorBanderaHandover, fechaEstimadaValida, tarifaYaInicia } from "../handoverProgramado";
import { tarifaCotizable } from "@/lib/date/fechaVigenciaCarga";

describe("handover programado", () => {
  it("bandera amarilla antes de la fecha estimada y verde al llegar", () => {
    expect(colorBanderaHandover("2027-01-10", "2027-01-09")).toBe("amarillo");
    expect(colorBanderaHandover("2027-01-10", "2027-01-10")).toBe("verde");
  });
  it("el handover se desbloquea desde el inicio de la tarifa", () => {
    expect(tarifaYaInicia("2027-01-01", "2026-12-31")).toBe(false);
    expect(tarifaYaInicia("2027-01-01", "2027-01-01")).toBe(true);
  });
  it("la fecha estimada no puede ser anterior al inicio de la tarifa", () => {
    expect(fechaEstimadaValida("2026-12-31", "2027-01-01")).toBe(false);
    expect(fechaEstimadaValida("2027-01-05", "2027-01-01")).toBe(true);
  });
  it("una tarifa que inicia en el futuro se puede cotizar si no ha vencido", () => {
    expect(tarifaCotizable({ vigente_hasta: "2027-01-31" }, "2026-12-10")).toBe(true);
    expect(tarifaCotizable({ vigente_hasta: "2026-12-01" }, "2026-12-10")).toBe(false);
  });
});
