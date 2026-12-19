/**
 * CXP-NEW-12 — el diálogo de pago en lote se inicializa UNA sola vez por
 * apertura. Antes, cualquier refetch en segundo plano de las facturas o del
 * saldo borraba los importes ya editados y regeneraba la llave de idempotencia.
 */
import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";

vi.mock("@/features/tesoreria/hooks", () => ({
  useCuentasBancarias: () => ({ data: [] }),
}));
vi.mock("@/features/catalogos/hooks/useTcDofPorFecha", () => ({
  useTcDofPorFecha: () => ({ data: null }),
}));
const mutateAsync = vi.fn();
vi.mock("@/features/cxp/hooks/usePagoProveedorLote", () => ({
  usePagoProveedorLote: () => ({ mutateAsync, isPending: false }),
}));

const { usePagoLoteState } = await import("../usePagoLoteState");

const factura = (id: string, saldo: number) =>
  ({
    factura_id: id, folio_proveedor: id, saldo, moneda: "MXN",
    fecha_vencimiento: "2026-06-30", fecha_emision: "2026-06-01",
  }) as never;

function args(facturas: unknown[]) {
  return {
    open: true,
    proveedorId: "p1",
    proveedorOrigen: "manual" as never,
    moneda: "MXN",
    facturas: facturas as never,
    onOpenChange: vi.fn(),
    onDone: vi.fn(),
  };
}

describe("usePagoLoteState · inicialización una vez por apertura", () => {
  it("conserva los importes editados cuando llega un refetch de facturas", () => {
    const lista = [factura("f1", 1000), factura("f2", 500)];
    const { result, rerender } = renderHook((p: { facturas: unknown[] }) =>
      usePagoLoteState(args(p.facturas)), { initialProps: { facturas: lista } });

    act(() => result.current.setMonto("f1", 250));
    expect(result.current.renglones.find((r) => r.factura_id === "f1")?.monto).toBe(250);

    // Refetch en segundo plano: MISMOS datos, nueva referencia de arreglo.
    rerender({ facturas: [factura("f1", 1000), factura("f2", 500)] });

    expect(result.current.renglones.find((r) => r.factura_id === "f1")?.monto).toBe(250);
    // El total sugerido tampoco se reescribe con el saldo recalculado.
    expect(result.current.total).toBe("1500");
  });

  it("bloquea doble submit síncrono mientras la mutación está en vuelo aunque isPending sea false", async () => {
    let resolver!: () => void;
    mutateAsync.mockReset().mockImplementation(() => new Promise<void>((r) => { resolver = r; }));
    const { result } = renderHook(() => usePagoLoteState(args([factura("f1", 1000), factura("f2", 500)])));
    act(() => result.current.setMetodo("Efectivo"));

    let p1!: Promise<void>;
    let p2!: Promise<void>;
    await act(async () => {
      p1 = result.current.submit();
      p2 = result.current.submit();
      await p2;
    });
    expect(mutateAsync).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolver();
      await p1;
    });
  });
});
