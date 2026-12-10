import { afterEach, describe, expect, it, vi } from "vitest";
import { rangoDePreset } from "../useEstadoCuentaDateRange";

describe("periodos de emisión en México", () => {
  afterEach(() => { vi.useRealTimers(); });

  it.each([
    ["2026-12-01T02:30:00Z", "2026-11-30", "2026-11-01", "2026-10-01", "2026-01-01"],
    ["2027-01-01T02:30:00Z", "2026-12-31", "2026-12-01", "2026-10-01", "2026-01-01"],
    ["2027-01-01T06:00:00Z", "2027-01-01", "2027-01-01", "2027-01-01", "2027-01-01"],
  ])("aplica el día de negocio en %s", (instante, hasta, mes, trimestre, anio) => {
    vi.useFakeTimers().setSystemTime(new Date(instante));
    expect(rangoDePreset("mes")).toEqual({ desde: mes, hasta });
    expect(rangoDePreset("trimestre")).toEqual({ desde: trimestre, hasta });
    expect(rangoDePreset("anio")).toEqual({ desde: anio, hasta });
  });

  it("abarca exactamente 30 fechas inclusivas sin modificar Histórico", () => {
    vi.useFakeTimers().setSystemTime(new Date("2026-12-10T16:00:00Z"));
    expect(rangoDePreset("30d")).toEqual({ desde: "2026-11-11", hasta: "2026-12-10" });
    expect(rangoDePreset("historico")).toEqual({ desde: null, hasta: null });
  });
});
