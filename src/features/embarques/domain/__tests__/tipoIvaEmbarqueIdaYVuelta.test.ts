/**
 * SAT 01 — Viaje completo del tratamiento fiscal en "Ventas de embarques":
 * lectura de la fila guardada → edición de otro campo → payload de guardado.
 * Y guardas estáticas sobre la migración preparada (no se aplica aquí).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { mapConceptoVentaDbAFila } from "@/features/embarques/domain/hidratarConceptoVenta";
import { buildConceptosVentaPayload } from "@/features/embarques/domain/mappers/embarqueToDbConceptos";
import { extractBaselineFunction } from "@/test/helpers/baselineSql";

const FILA_DB_NO_OBJETO = {
  id: "11111111-1111-4111-8111-111111111111",
  descripcion: "Maniobras SAT 01",
  cantidad: 1,
  precio_unitario: "500.00",
  moneda: "MXN",
  contenedor_id: null,
  estado_facturacion: "pendiente",
  aplica_iva: false,
  tasa_iva_aplicada: null,
  tipo_iva: "no_objeto",
};

describe("Ventas de embarques — ida y vuelta de tipo_iva", () => {
  it("una fila SAT 01 se hidrata, se edita otro campo y sigue SAT 01 al guardar", () => {
    const fila = mapConceptoVentaDbAFila(FILA_DB_NO_OBJETO, 0);
    expect(fila.tipoIva).toBe("no_objeto");
    expect(fila.aplicaIva).toBe(false);
    expect(fila.dbId).toBe(FILA_DB_NO_OBJETO.id);

    // El usuario sólo cambia la cantidad.
    const editada = { ...fila, cantidad: 3 };
    const [payload] = buildConceptosVentaPayload([editada]);

    expect(payload.id).toBe(FILA_DB_NO_OBJETO.id);
    expect(payload.tipo_iva).toBe("no_objeto");
    expect(payload.aplica_iva).toBe(false);
    expect(payload.total).toBe(1500);
  });

  it("una fila legacy (tipo_iva NULL) no gana tratamiento explícito", () => {
    const fila = mapConceptoVentaDbAFila(
      { ...FILA_DB_NO_OBJETO, aplica_iva: true, tasa_iva_aplicada: "0.16", tipo_iva: null },
      0,
    );
    expect(fila.tipoIva).toBeNull();
    const [payload] = buildConceptosVentaPayload([fila]);
    expect("tipo_iva" in payload).toBe(false);
    expect(payload.tasa_iva_aplicada).toBe(0.16);
  });

  it("la lectura de conceptos_venta selecciona tipo_iva", () => {
    const src = readFileSync(
      resolve(process.cwd(), "src/features/embarques/services/queries/conceptos.ts"),
      "utf8",
    );
    expect(src).toMatch(/tasa_iva_aplicada, tipo_iva/);
  });
});

describe("Esquema vivo — RPCs de conceptos_venta conservan tipo_iva", () => {
  it("crear_embarque_completo inserta tipo_iva en conceptos_venta", () => {
    const { body } = extractBaselineFunction("crear_embarque_completo");
    expect(body).toContain("conceptos_venta");
    expect(body).toContain("tipo_iva");
    expect(body).toMatch(/(?:cv|v_venta)->>'tipo_iva'/);
  });

  it("actualizar_embarque_completo actualiza e inserta tipo_iva en conceptos_venta", () => {
    const { body } = extractBaselineFunction("actualizar_embarque_completo");
    expect(body).toContain("conceptos_venta");
    expect(body).toContain("tipo_iva");
    expect(body).toMatch(/tipo_iva\s*=/);
  });

  it("_crear_embarque_replicar_conceptos y duplicar_embarque_completo propagan tipo_iva", () => {
    const replicar = extractBaselineFunction("_crear_embarque_replicar_conceptos").body;
    expect(replicar).toContain("conceptos_venta");
    expect(replicar).toContain("tipo_iva");

    const duplicar = extractBaselineFunction("duplicar_embarque_completo").body;
    expect(duplicar).toContain("conceptos_venta");
    expect(duplicar).toContain("tipo_iva");
  });
});
