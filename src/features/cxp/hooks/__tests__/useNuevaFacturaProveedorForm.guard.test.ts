import { describe, it, expect, vi, beforeEach } from "vitest";

const notifyErrorMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ui/appFeedback", () => ({
  notifyError: (...args: unknown[]) => notifyErrorMock(...args),
}));

import {
  puedeContinuarSubmit,
  puedeContinuarTope,
  puedePersistirFactura,
} from "@/features/cxp/hooks/useNuevaFacturaProveedorForm.guard";
import type { CfdiConceptoParsed } from "@/features/cxp/services";
import type { FacturaFormValues } from "@/features/cxp/types";

function makeCfdiConcepto(overrides: Partial<CfdiConceptoParsed> = {}): CfdiConceptoParsed {
  return {
    descripcion: "Flete",
    cantidad: 1,
    valor_unitario: 100,
    importe: 100,
    ...overrides,
  } as CfdiConceptoParsed;
}

describe("useNuevaFacturaProveedorForm.guard", () => {
  beforeEach(() => {
    notifyErrorMock.mockReset();
  });

  it("puedeContinuarSubmit permite continuar inmediatamente si hay conceptos CFDI o vínculos", () => {
    expect(
      puedeContinuarSubmit({
        cfdiConceptos: [makeCfdiConcepto()],
        hayVinculos: false,
        manuales: { conceptos: [] },
        cuadreManual: { puedeAprobar: false, suma: 0, diferencia: 100 } as never,
        subtotal: 100,
      }),
    ).toBe(true);

    expect(
      puedeContinuarSubmit({
        cfdiConceptos: [],
        hayVinculos: true,
        manuales: { conceptos: [] },
        cuadreManual: { puedeAprobar: false, suma: 0, diferencia: 100 } as never,
        subtotal: 100,
      }),
    ).toBe(true);
    expect(notifyErrorMock).not.toHaveBeenCalled();
  });

  it("puedeContinuarSubmit bloquea y notifica cuando faltan conceptos manuales o no cuadran", () => {
    expect(
      puedeContinuarSubmit({
        cfdiConceptos: [],
        hayVinculos: false,
        manuales: { conceptos: [] },
        cuadreManual: { puedeAprobar: true, suma: 0, diferencia: 0 } as never,
        subtotal: 100,
      }),
    ).toBe(false);
    expect(notifyErrorMock).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ method: "FEATURES_CXP_HOOKS_USENUEVAFACTURAPROVEEDORFORM_SIN_CONCEPTOS" }),
    );

    notifyErrorMock.mockReset();
    expect(
      puedeContinuarSubmit({
        cfdiConceptos: [],
        hayVinculos: false,
        manuales: { conceptos: [{ descripcion: "x" }] },
        cuadreManual: { puedeAprobar: false, suma: 80, diferencia: 20 } as never,
        subtotal: 100,
        moneda: "USD",
      }),
    ).toBe(false);
    expect(notifyErrorMock).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ method: "FEATURES_CXP_HOOKS_USENUEVAFACTURAPROVEEDORFORM_DESCUADRE" }),
    );

    notifyErrorMock.mockReset();
    expect(
      puedeContinuarSubmit({
        cfdiConceptos: [],
        hayVinculos: false,
        manuales: { conceptos: [{ descripcion: "x" }] },
        cuadreManual: { puedeAprobar: true, suma: 100, diferencia: 0 } as never,
        subtotal: 100,
      }),
    ).toBe(true);
  });

  it("puedeContinuarTope permite si no excede y bloquea notificando el excedente cuando rebasa", () => {
    expect(puedeContinuarTope({ excede: false, asignado: 90, excedente: 0 } as never, 100, "MXN")).toBe(true);
    expect(notifyErrorMock).not.toHaveBeenCalled();

    expect(puedeContinuarTope({ excede: true, asignado: 150, excedente: 50 } as never, 100, "MXN")).toBe(false);
    expect(notifyErrorMock).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ method: "FEATURES_CXP_HOOKS_USENUEVAFACTURAPROVEEDORFORM_TOPE_VINCULACION" }),
    );
  });

  it("puedePersistirFactura exige categoriaId, cantidades válidas y cuadre normalizado de conceptos", () => {
    const baseValues = { categoriaId: "cat-1", subtotal: "100", moneda: "MXN" } as FacturaFormValues;

    expect(puedePersistirFactura({ ...baseValues, categoriaId: "" }, [])).toBe(false);
    expect(notifyErrorMock).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ method: "FEATURES_CXP_HOOKS_USENUEVAFACTURAPROVEEDORFORM_CATEGORIA_PRE" }),
    );

    // Sin conceptos es válido
    notifyErrorMock.mockReset();
    expect(puedePersistirFactura(baseValues, [])).toBe(true);

    // Cantidad inválida (0)
    expect(puedePersistirFactura(baseValues, [makeCfdiConcepto({ cantidad: 0 })])).toBe(false);
    expect(notifyErrorMock).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ method: "CXP_CONCEPTOS_CANTIDAD_INVALIDA" }),
    );

    // Descuadre de subtotal
    notifyErrorMock.mockReset();
    expect(puedePersistirFactura(baseValues, [makeCfdiConcepto({ importe: 50 })])).toBe(false);
    expect(notifyErrorMock).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ method: "CXP_CONCEPTOS_NORMALIZADOS_DESCUADRE" }),
    );

    // Cuadre válido
    notifyErrorMock.mockReset();
    expect(puedePersistirFactura(baseValues, [makeCfdiConcepto({ cantidad: 1, importe: 100 })])).toBe(true);
    expect(notifyErrorMock).not.toHaveBeenCalled();
  });
});
