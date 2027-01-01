import { beforeEach, describe, expect, it, vi } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));

import { recuperarClaimRep } from "../claimPending";

describe("recuperarClaimRep", () => {
  beforeEach(() => invoke.mockReset());

  it("verifica el REP del pago con la función de recuperación", async () => {
    invoke.mockResolvedValueOnce({ data: { outcome: "promovido", uuid: "dato privado" }, error: null });

    await expect(recuperarClaimRep("pago-1")).resolves.toEqual({ outcome: "promovido" });
    expect(invoke).toHaveBeenCalledExactlyOnceWith("facturapi-recuperar-claim", { body: { pago_id: "pago-1" } });
  });

  it.each([
    { status: 425, outcome: "too_early" },
    { status: 409, outcome: "timbrado_pendiente" },
    { status: 409, outcome: "claim_perdido" },
    { status: 409, outcome: "sin_cambios" },
  ])("normaliza $outcome aunque llegue con HTTP $status", async ({ status, outcome }) => {
    invoke.mockResolvedValueOnce({
      data: null,
      error: { context: new Response(JSON.stringify({ outcome, edad_minutos: 2, message: "dato privado" }), { status }) },
    });

    await expect(recuperarClaimRep("pago-1")).resolves.toEqual({ outcome, edad_minutos: 2 });
  });

  it.each([{ error: "db_update_failed", message: "dato privado" }, { outcome: "liberado" }])(
    "trata una respuesta HTTP fallida como fallo seguro sin autorizar otro timbrado",
    async (body) => {
      invoke.mockResolvedValueOnce({ data: null, error: { context: new Response(JSON.stringify(body), { status: 500 }) } });

      await expect(recuperarClaimRep("pago-1")).rejects.toThrow(/^No se pudo verificar y recuperar el REP\./);
      expect(invoke).toHaveBeenCalledTimes(1);
    },
  );
});
