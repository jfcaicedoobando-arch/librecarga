import { beforeEach, expect, it, vi } from "vitest";
import { fetchEstadoHandover, fetchHandoversPendientes, fetchInicioTarifa, programarHandover } from "../handoverProgramado";

const { range, order, rpc, maybeSingle } = vi.hoisted(() => ({
  range: vi.fn(), order: vi.fn(), rpc: vi.fn(), maybeSingle: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select() { return this; }, is() { return this; }, eq() { return this; }, not() { return this; },
      order(k: string) { order(k); return this; }, range, maybeSingle,
    }),
    rpc,
  },
}));

beforeEach(() => vi.resetAllMocks());

it("RC116-010 · conserva el primer pendiente por oportunidad al atravesar la fila 5000", async () => {
  const filas = Array.from({ length: 5002 }, (_, i) => ({
    id: String(i), folio: String(i), fecha_estimada_operacion: "2026-12-12", oportunidad_id: i === 5001 ? "0" : String(i),
  }));
  range.mockImplementation((desde, hasta) => ({ data: filas.slice(desde, hasta + 1), error: null }));
  const porOportunidad = await fetchHandoversPendientes();
  expect(porOportunidad.size).toBe(5001);
  expect(porOportunidad.get("0")?.cotizacionId).toBe("0");
  expect(porOportunidad.get("5000")?.cotizacionId).toBe("5000");
  expect(order.mock.calls.slice(-2).flat()).toEqual(["fecha_estimada_operacion", "id"]);
});

it("RC116-010 · si la página siguiente falla no entrega el mapa parcial", async () => {
  range.mockResolvedValueOnce({ data: Array(1000).fill({}), error: null });
  range.mockResolvedValueOnce({ data: null, error: new Error("Página no disponible") });
  await expect(fetchHandoversPendientes()).rejects.toThrow(/no disponible/);
});

it("RC116-006/007 · distingue una tarifa ausente de una fecha sin verificar", async () => {
  maybeSingle.mockResolvedValue({ data: null, error: null });
  await expect(fetchInicioTarifa(null)).resolves.toBeNull();
  await expect(fetchInicioTarifa("tarifa")).rejects.toThrow(/verificar/);
  rpc.mockReturnValue({ single: () => ({ data: null, error: null }) });
  await expect(fetchEstadoHandover("cot")).rejects.toThrow(/verificar/);
});

it("RC116-008 · transmite la fecha que se leyó y conserva el rechazo de una versión obsoleta", async () => {
  rpc.mockResolvedValue({ error: new Error("LC_FECHA_HANDOVER_CAMBIO") });
  await expect(programarHandover("cot", "2026-12-20", "2026-12-17")).rejects.toThrow(/CAMBIO/);
  expect(rpc).toHaveBeenCalledWith("cotizacion_programar_handover_revisado", {
    p_cotizacion_id: "cot", p_fecha: "2026-12-20", p_fecha_esperada: "2026-12-17",
  });
});
