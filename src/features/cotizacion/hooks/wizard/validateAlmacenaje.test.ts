import { describe, expect, it } from "vitest";
import { COTIZACION_FORM_DEFAULTS } from "@/features/cotizacion/types";
import { validateAlmacenaje } from "./validateAlmacenaje";

const valida = {
  ...COTIZACION_FORM_DEFAULTS, modo: "Almacenaje", almacenajeTarifaId: "tarifa",
  almacenajeFechaIngreso: "2027-01-01", almacenajeFechaSalida: "2027-01-10", almacenajeCantidad: 2,
};

describe("validateAlmacenaje", () => {
  it("exige tarifa, fechas y cantidad en el servicio independiente", () => {
    expect(validateAlmacenaje({ ...valida, almacenajeTarifaId: null })).toContain("tarifa");
    expect(validateAlmacenaje({ ...valida, almacenajeFechaSalida: "" })).toContain("fechas");
    expect(validateAlmacenaje({ ...valida, almacenajeCantidad: 0 })).toContain("cantidad");
  });

  it("acepta almacenaje complementario válido y rechaza salida anterior", () => {
    expect(validateAlmacenaje(valida)).toBeNull();
    expect(validateAlmacenaje({ ...valida, modo: "Terrestre" })).toBeNull();
    expect(validateAlmacenaje({ ...valida, almacenajeFechaSalida: "2026-12-31" })).toContain("posterior");
  });

  it("acepta decimales hasta 3 posiciones y rechaza valores inválidos", () => {
    expect(validateAlmacenaje({ ...valida, almacenajeCantidad: 0.5 })).toBeNull();
    expect(validateAlmacenaje({ ...valida, almacenajeCantidad: 12.345 })).toBeNull();
    expect(validateAlmacenaje({ ...valida, almacenajeCantidad: 1.2345 })).toContain("3 decimales");
    expect(validateAlmacenaje({ ...valida, almacenajeCantidad: -1 })).toContain("cantidad");
  });
});
