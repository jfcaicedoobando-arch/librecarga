import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { proveedorDesdeCostos } from "../handover";

const r = (proveedor: string, tarifa: string | null = null, recargo: string | null = null) =>
  ({ proveedor, costeo_tarifa_id: tarifa, costeo_tarifa_recargo_id: recargo });

describe("proveedorDesdeCostos", () => {
  it("prefiere el proveedor del flete de la tarifa", () => {
    expect(proveedorDesdeCostos([r("Recargo SA", "t1", "x"), r("ALTAMIRA LOGÍSTICA", "t1"), r("Manual")])).toBe("ALTAMIRA LOGÍSTICA");
  });
  it("sin tarifa usa los proveedores capturados sin repetir", () => {
    expect(proveedorDesdeCostos([r("A"), r(" A "), r(""), r("B")])).toBe("A, B");
  });
  it("sin proveedores devuelve null", () => {
    expect(proveedorDesdeCostos([r("")])).toBeNull();
  });
});
