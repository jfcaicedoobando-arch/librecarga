import { expect, it, vi } from "vitest";
import { fetchDireccionTotales } from "../services/loaders";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/features/facturacion", () => ({ fetchVentaFacturadaEmbarques: vi.fn() }));

it("conserva divisas, saldos negativos y grupos sin actividad", async () => {
  const data = {
    embarques: 2, ventas: { MXN: 98.01, USD: -12.15 }, costos: { EUR: 12 }, facturado: {}, cobrado: {},
  };
  rpc.mockResolvedValueOnce({ data });
  await expect(fetchDireccionTotales("2026-01-01")).resolves.toEqual(data);
  expect(rpc).toHaveBeenCalledWith("direccion_totales", { p_desde: "2026-01-01" });
  rpc.mockResolvedValueOnce({ data: { ...data, cobrado: { USD: null } } });
  await expect(fetchDireccionTotales("2026-01-01")).rejects.toThrow();
  const error = new Error("Sin acceso");
  rpc.mockResolvedValueOnce({ error });
  await expect(fetchDireccionTotales("2026-01-01")).rejects.toBe(error);
});
