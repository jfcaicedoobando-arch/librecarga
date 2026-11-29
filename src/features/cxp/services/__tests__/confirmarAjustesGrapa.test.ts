import { describe, it, expect, vi } from "vitest";
import { confirmarAjustesGrapa, textoConfirmacionAjustes } from "@/features/cxp/utils/confirmarAjustesGrapa";

const ajuste = { descripcion: "Flete Marítimo", monto: 6540, original: 6485, facturado: 13025 };

describe("confirmarAjustesGrapa", () => {
  it("muestra el detalle con el monto de la diferencia", () => {
    const t = textoConfirmacionAjustes([ajuste], "USD");
    expect(t).toContain("Flete Marítimo");
    expect(t).toContain("6,540.00");
  });

  it("si el usuario rechaza en el diálogo, no se agrega", () => {
    expect(confirmarAjustesGrapa([ajuste], "USD", () => false)).toBe(false);
  });

  it("sin resolver explícito falla cerrado (sin window.confirm)", () => {
    expect(confirmarAjustesGrapa([ajuste], "USD")).toBe(false);
  });

  it("sin notas no pregunta", () => {
    const spy = vi.fn(() => true);
    expect(confirmarAjustesGrapa([], "USD", spy)).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });
});
