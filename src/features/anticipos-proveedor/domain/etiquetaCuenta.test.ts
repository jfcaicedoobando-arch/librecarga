import { expect, it } from "vitest";
import { etiquetaCuenta } from "./etiquetaCuenta";

it("abrevia únicamente el alias estándar con una terminación verificada", () => {
  const c = { id: "1", alias: "BBVA MXN 1234", numero_cuenta: "99-12-34", banco: "BBVA", moneda: "MXN" };
  expect(etiquetaCuenta(c)).toBe("BBVA · 1234 · MXN");
  expect(etiquetaCuenta({ ...c, alias: "Operación" })).toContain("Operación — BBVA");
  expect(etiquetaCuenta({ ...c, numero_cuenta: "5678" })).toContain("1234 · •5678");
  expect(etiquetaCuenta({ ...c, numero_cuenta: null })).toContain("BBVA MXN 1234");
});
