import { expect, it } from "vitest";
import { validarTarifaVigente } from "../validarTarifaVigente";
import { makeTopRow } from "./tarifaVigente.fixture";

const tarifa = {
  ...makeTopRow(), agente_proveedor_id: null, agente_proveedor_nombre: null,
  naviera_demora_desde_dia: null, naviera_demora_hasta_dia: null, naviera_demora_moneda: null,
};
it("preserva un flete válido de cero y los campos opcionales del catálogo", () => {
  const fila = { ...tarifa, flete_base: 0, naviera_demora_moneda: "EUR" };
  expect(validarTarifaVigente(fila)).toEqual(fila);
});

it("no convierte en gratuita una tarifa sin flete ni acepta una sin identificador", () => {
  expect(() => validarTarifaVigente({ ...tarifa, flete_base: null })).toThrow();
  expect(() => validarTarifaVigente({ ...tarifa, id: null })).toThrow();
});
