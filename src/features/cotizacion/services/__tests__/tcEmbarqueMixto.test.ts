import { describe, expect, it } from "vitest";
import { requiereTipoCambioCotizacion } from "../../domain/mezclaMonedas";
import { buildVentaCotizacionPayload } from "../ventaPayload";

const venta = [{ moneda: "USD", cantidad: 1, precio_unitario: 100, total: 100 }];
const costo = { moneda: "MXN", costo_unitario: 20, cantidad: 1, precio_venta: 0 };
describe("TC de embarque con costo local sin venta", () => {
  it.each([null, 0, -1, Infinity, NaN])("rechaza %s aunque la tarifa sea USD", tipoCambioUsd => {
    expect(requiereTipoCambioCotizacion(venta, [], "USD", "USD", [costo])).toBe(true);
    expect(() => buildVentaCotizacionPayload({ conceptosVenta: venta, costosInternos: [costo], tipoCambioUsd, monedaTarifa: "USD" })).toThrow(/tipo de cambio/i);
  });
  it("no convierte el costo en venta", () => {
    expect(buildVentaCotizacionPayload({ conceptosVenta: venta, costosInternos: [costo], tipoCambioUsd: 18.5 }))
      .toMatchObject({ subtotal: 100, moneda: "USD", tipo_cambio_usd: 18.5 });
  });
  it("ignora bajas y ceros pero detecta ajustes negativos y la mezcla inversa", () => {
    expect(requiereTipoCambioCotizacion(venta, [], null, null, [{ ...costo, deleted_at: "ayer" }, { ...costo, cantidad: 0 }])).toBe(false);
    expect(requiereTipoCambioCotizacion([], venta, null, null, [{ ...costo, moneda: "USD", costo_total: -1 }])).toBe(true);
  });
});
