import { describe, expect, it, vi } from "vitest";
import { conciliarConPago } from "../conciliacionVincular";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/lib/observability/reportCaughtError", () => ({ reportCaughtError: vi.fn() }));

describe("rechazos de la transacción de conciliación", () => {
  it.each([
    "LC_MOVIMIENTO_PAGO_INEXISTENTE", "LC_MOVIMIENTO_ORG_MISMATCH", "LC_MOVIMIENTO_SENTIDO_COBRO",
    "LC_MOVIMIENTO_SENTIDO_PAGO", "LC_MOVIMIENTO_MONTO_MISMATCH", "LC_MOVIMIENTO_DIVISA_MISMATCH",
  ])("preserva el código %s de la guarda SQL", async (code) => {
    rpc.mockResolvedValueOnce({ error: { code: "23514", message: code + ": revisa el movimiento" } });
    await expect(conciliarConPago("mov", "cxc", "pago")).rejects.toMatchObject({ code });
  });
});
