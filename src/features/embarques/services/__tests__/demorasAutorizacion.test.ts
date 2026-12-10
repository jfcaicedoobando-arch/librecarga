import { beforeEach, describe, expect, it, vi } from "vitest";

const { fromMock, rpcMock } = vi.hoisted(() => ({ fromMock: vi.fn(), rpcMock: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: fromMock, rpc: rpcMock } }));

import { decidirDemora, fetchDemorasPendientes } from "../demorasAutorizacion";

function queryChain(data: unknown, error: unknown = null) {
  const self: Record<string, unknown> = {
    select: () => self,
    eq: () => self,
    is: () => self,
    limit: () => Promise.resolve({ data, error }),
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
