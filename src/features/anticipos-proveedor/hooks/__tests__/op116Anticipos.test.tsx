import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { createWrapper } from "@/test/utils/queryWrapper";
import { validarMontoAplicacion } from "../../domain/validarMontoAplicacion";
import { fetchAplicadoEnEmbarque } from "../../services/anticiposProveedorService";
import { useFacturasAbiertasProveedor } from "../useFacturasAbiertasProveedor";

const { cargar } = vi.hoisted(() => ({ cargar: vi.fn() }));
vi.mock("@/features/cxp/services", () => ({
  fetchFacturasCxP: cargar, registrarAnticipo: vi.fn(), aplicarAnticipo: vi.fn(),
  devolverAnticipo: vi.fn(), cancelarAnticipo: vi.fn(), vincularAnticipoEmbarque: vi.fn(),
}));
const m = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: m.supabase }));
beforeEach(() => m.resetResults());
function filas(tabla: string, data: unknown[]) {
  m.setTableResultOnce(tabla, { data, error: null });
}

it("OP116-014: una factura vencida por un centavo admite aplicaciones, una pagada o sin deuda no", async () => {
  const abierta = { id: "viva", saldo: 0.01, estatus: "Vencida" };
  cargar.mockResolvedValue([abierta, { id: "cero", saldo: 0, estatus: "Vigente" },
    { id: "pagada", saldo: 0.01, estatus: "Pagada" }]);
  const { result } = renderHook(() => useFacturasAbiertasProveedor("proveedor"), { wrapper: createWrapper() });
  await waitFor(() => expect(result.current.data).toEqual([abierta]));
  expect(cargar).toHaveBeenCalledWith({ proveedor_id: "proveedor" });
});

it("OP116-010: un saldo a favor agotado no admite aplicar otro centavo", () => {
  const base = { montoNum: 0.01, monedaAnticipo: "MXN", monedaFactura: "MXN", tope: 1, fecha: "2026-12-10" };
  expect(validarMontoAplicacion({ ...base, disponible: 0 }).ok).toBe(false);
  expect(validarMontoAplicacion({ ...base, disponible: 0.01 }).ok).toBe(true);
});

it("OP116-015: todos los anticipos del expediente se filtran en servidor antes de paginar", async () => {
  const aplicacion = { anticipo_id: "anticipo", monto_aplicado: 1, proveedor_facturas: { embarque_id: "exp" } };
  filas("anticipos_aplicaciones", Array(1000).fill(aplicacion));
  filas("anticipos_aplicaciones", [
    { ...aplicacion, monto_aplicado: 42 }, { ...aplicacion, proveedor_facturas: { embarque_id: "otro" } },
  ]);
  expect(await fetchAplicadoEnEmbarque("exp")).toEqual({ anticipo: 1042 });
  expect(m.tableCalls).toHaveLength(2);
  for (const { opArgs } of m.tableCalls) {
    expect(opArgs[0][0]).toContain("!inner(embarque_id)");
    expect(opArgs).toContainEqual(["proveedor_facturas.embarque_id", "exp"]);
    expect(opArgs).toContainEqual(["deleted_at", null]);
  }
  expect(m.tableCalls[1].opArgs).toContainEqual([1000, 1999]);
});
