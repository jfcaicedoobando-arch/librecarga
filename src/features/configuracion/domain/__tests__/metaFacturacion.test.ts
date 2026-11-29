import { describe, expect, it } from "vitest";
import {
  META_FACTURACION_CATEGORIA,
  META_FACTURACION_CLAVE,
  normalizarMetaFacturacion,
} from "../metaFacturacion";

describe("metaFacturacion", () => {
  it("usa la clave comercial/meta_facturacion_mensual_mxn", () => {
    expect(META_FACTURACION_CATEGORIA).toBe("comercial");
    expect(META_FACTURACION_CLAVE).toBe("meta_facturacion_mensual_mxn");
  });

  it("retorna null cuando no está configurada o es inválida", () => {
    expect(normalizarMetaFacturacion(null)).toBeNull();
    expect(normalizarMetaFacturacion(undefined)).toBeNull();
    expect(normalizarMetaFacturacion("")).toBeNull();
    expect(normalizarMetaFacturacion(0)).toBeNull();
    expect(normalizarMetaFacturacion(-100)).toBeNull();
    expect(normalizarMetaFacturacion("abc")).toBeNull();
  });

  it("retorna el número positivo cuando es válido", () => {
    expect(normalizarMetaFacturacion(5_500_000)).toBe(5_500_000);
    expect(normalizarMetaFacturacion("3200000")).toBe(3_200_000);
  });
});
