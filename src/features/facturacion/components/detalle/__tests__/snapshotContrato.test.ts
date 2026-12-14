import { describe, expect, it } from "vitest";
import { conceptosDeSnapshot } from "@/lib/financial/conceptosSnapshot";
import { mapFacturaRows } from "@/lib/mappers/estadoResultadosRows";
import { parseConceptosSugeridos } from "../facturaNotasCreditoConceptos";

const concepto = {
  id: "renglon-1", descripcion: "Flete", cantidad: "1.5", precio_unitario: "100.10",
  tipo_iva: "gravado_8", tasa_iva_aplicada: "0.08", tasa_ret_isr: "0.0125", tasa_ret_iva: "0.04",
  product: { taxes: [{ type: "IVA", rate: "0.08", withholding: false }] },
};

describe("lectura del comprobante original", () => {
  it("conserva decimales, retenciones y linaje para la nota de crédito", () => {
    const snapshot = { conceptos: [concepto] };
    expect(conceptosDeSnapshot(snapshot)[0].product?.taxes?.[0].rate).toBe(0.08);
    expect(parseConceptosSugeridos(snapshot)[0]).toMatchObject({
      cantidad: 1.5, precio_unitario: 100.1, tipo_iva: "gravado_8", tasa_iva: 0.08,
      tasa_ret_isr: 0.0125, tasa_ret_iva: 0.04, concepto_factura_id: "renglon-1",
    });
  });

  it.each([false, "no es dinero", "1e500", [], {}])("no sugiere una NC parcial si falta un precio válido (%j)", (precio) => {
    const conceptos = [concepto, { ...concepto, precio_unitario: precio }];
    expect(parseConceptosSugeridos({ conceptos })).toEqual([]);
  });

  it("rechaza un periodo con filas truncadas en vez de sumar sólo una parte", () => {
    expect(() => mapFacturaRows([{ id: "F-1", subtotal: 10 }, null])).toThrow(/formato inválido/);
    expect(mapFacturaRows(null)).toEqual([]);
  });
});
