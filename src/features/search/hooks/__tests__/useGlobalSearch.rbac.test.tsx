import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AppRole } from "@/types/appRole";
import { useGlobalSearch } from "../useGlobalSearch";

const mocks = vi.hoisted(() => ({
  role: "admin" as AppRole,
  rows: [
    { id: "e1", label: "EMB-001", sublabel: "Marítimo", tipo: "embarque", url: "/embarques/e1" },
    { id: "f1", label: "FAC-001", sublabel: "Venta", tipo: "factura", url: "/facturacion/f1" },
    { id: "fp1", label: "FP-001", sublabel: "Proveedor", tipo: "factura_proveedor", url: "/compras/facturas/fp1" },
    { id: "c1", label: "Cliente SA", sublabel: "RFC", tipo: "cliente", url: "/clientes/c1" },
  ],
}));

vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveRole: mocks.role }),
}));
vi.mock("@/features/search/services", () => ({
  buscarGlobal: vi.fn(async () => mocks.rows),
}));

describe("useGlobalSearch · filtrado RBAC", () => {
  it("oculta embarques, facturas de venta y facturas de proveedor para vendedor", async () => {
    mocks.role = "vendedor";
    const { result } = renderHook(() => useGlobalSearch());
    const items = await result.current("001");
    expect(items.map((i) => i.type)).toEqual(["cliente"]);
  });

  it("oculta facturas de venta y proveedor para coordinador_logistico pero mantiene embarques y clientes", async () => {
    mocks.role = "coordinador_logistico";
    const { result } = renderHook(() => useGlobalSearch());
    const items = await result.current("001");
    expect(items.map((i) => i.type)).toEqual(["embarque", "cliente"]);
  });

  it("permite todos los resultados accesibles para admin", async () => {
    mocks.role = "admin";
    const { result } = renderHook(() => useGlobalSearch());
    const items = await result.current("001");
    expect(items.map((i) => i.type)).toEqual(["embarque", "factura", "factura_proveedor", "cliente"]);
  });
});
