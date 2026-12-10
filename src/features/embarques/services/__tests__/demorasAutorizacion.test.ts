import { beforeEach, describe, expect, it, vi } from "vitest";

const { fromMock, rpcMock } = vi.hoisted(() => ({ fromMock: vi.fn(), rpcMock: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: fromMock, rpc: rpcMock } }));

import { decidirDemora, fetchDemorasPendientes } from "../demorasAutorizacion";

function queryChain(data: unknown[], error: unknown = null) {
  const self: Record<string, unknown> = {
    select: () => self,
    eq: () => self,
    is: () => self,
    order: () => self,
    range: (desde: number, hasta: number) => Promise.resolve({ data: data.slice(desde, hasta + 1), error }),
  };
  return self;
}

describe("demorasAutorizacion", () => {
  beforeEach(() => vi.clearAllMocks());

  it("fetchDemorasPendientes consulta costos y ventas pendientes del embarque", async () => {
    fromMock.mockImplementation((t: string) =>
      queryChain(t === "conceptos_costo" ? [{ id: "c1" }] : [{ id: "v1" }]),
    );
    await expect(fetchDemorasPendientes("emb-1")).resolves.toEqual({
      costos: [{ id: "c1" }],
      ventas: [{ id: "v1" }],
    });
  });

  it.each([199, 200, 201])("RO-010 lee los %i costos y ventas pendientes sin recortar la ficha", async (n) => {
    const filas = Array.from({ length: n }, (_, i) => ({ id: String(i) }));
    fromMock.mockImplementation(() => queryChain(filas));
    const resultado = await fetchDemorasPendientes("emb");
    expect(resultado.costos).toEqual(filas);
    expect(resultado.ventas).toEqual(filas);
    expect(fromMock).toHaveBeenCalledTimes(n < 200 ? 2 : 4);
  });

  it("RO-010 no presenta una ficha parcial ante un fallo de la segunda página", async () => {
    const filas = Array.from({ length: 200 }, (_, i) => ({ id: String(i) }));
    fromMock.mockReturnValueOnce(queryChain(filas)).mockReturnValueOnce(queryChain([]))
      .mockReturnValueOnce(queryChain([], new Error("lectura incompleta")));
    await expect(fetchDemorasPendientes("emb")).rejects.toThrow("lectura incompleta");
  });

  it("decidirDemora invoca autorizar_demora con los parámetros exactos y propaga errores", async () => {
    rpcMock.mockResolvedValueOnce({ error: null });
    await decidirDemora({ id: "c1", tipo: "costo", monto: 500, moneda: "MXN", revision: "2026-01-01T00:00:00Z", decision: "rechazar", motivo: "Sin soporte" });
    expect(rpcMock).toHaveBeenCalledWith("autorizar_demora", {
      p_concepto_id: "c1",
      p_tipo: "costo",
      p_decision: "rechazar",
      p_motivo: "Sin soporte", p_monto_revisado: 500, p_moneda_revisada: "MXN", p_revision: "2026-01-01T00:00:00Z",
    });

    rpcMock.mockResolvedValueOnce({ error: new Error("LC_DEMORA_SIN_PERMISO") });
    await expect(decidirDemora({ id: "c1", tipo: "venta", monto: 500, moneda: "MXN", revision: "2026-01-01T00:00:00Z", decision: "autorizar" }))
      .rejects.toThrow("LC_DEMORA_SIN_PERMISO");
  });
});
