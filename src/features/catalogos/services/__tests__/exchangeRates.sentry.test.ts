/**
 * Plan A (audit Sentry): valida que `fetchExchangeRates()` reporta a Sentry
 * cuando la edge function falla con un error no transitorio, y que para
 * `FunctionsFetchError` (fallo de red) devuelve el fallback sin reportar.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({
  captureException: vi.fn(),
  addBreadcrumb: vi.fn(),
  invoke: vi.fn(),
}));

vi.mock("@sentry/react", () => ({
  isEnabled: () => true,
  captureException: mocks.captureException,
  addBreadcrumb: mocks.addBreadcrumb,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: mocks.invoke } },
}));
vi.mock("@/lib/observability/sentry/core", () => ({ initSentry: vi.fn(), isSentryReady: () => true }));

import { fetchExchangeRates } from "../index";

beforeEach(() => {
  mocks.captureException.mockClear();
  mocks.addBreadcrumb.mockClear();
  mocks.invoke.mockReset();
});
afterEach(() => vi.clearAllMocks());

async function flush() {
  for (let i = 0; i < 6; i++) await Promise.resolve();
  for (let k = 0; k < 5; k++) await new Promise((r) => setTimeout(r, 0));
}

describe("fetchExchangeRates — captureException", () => {
  it.each(["", "30/10/2026", "2026-02-30", "2999-10-02"])("no sustituye la fecha inválida %s por hoy", async (fecha) => {
    await expect(fetchExchangeRates(fecha)).rejects.toThrow("Fecha de aplicación");
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("envía la fecha solicitada y distingue la publicación de una captura manual", async () => {
    const data = { usdMxn: 18, fuente: "sidof_158", fechaAplicada: "2026-10-02" };
    mocks.invoke.mockResolvedValueOnce({ data }).mockResolvedValueOnce({ data: { ...data, fuente: "manual" } });
    expect((await fetchExchangeRates("2026-10-05")).fechaAplicada).toBe("2026-10-02");
    expect(mocks.invoke).toHaveBeenCalledWith("exchange-rates", { body: { fecha: "2026-10-05" } });
    await expect(fetchExchangeRates("2026-10-05")).resolves.toMatchObject({ fuente: "manual", fechaAplicada: undefined });
  });

  it.each([
    {}, { fuente: "banxico_sie" }, { fuente: "sidof_158", fechaAplicada: "2026-10-05" },
    { fuente: "sidof_158", fechaAplicada: "2026-09-27" },
    { fuente: "sidof_158", fechaAplicada: "2026-10-02", fechaSolicitada: "2026-10-04" },
  ])("descarta tasas de otro día, sin verificar o de la serie anterior %o", async (fila) => {
    mocks.invoke.mockResolvedValueOnce({ data: { usdMxn: 18, es_fallback: false, ...fila } });
    await expect(fetchExchangeRates("2026-10-05")).resolves.toMatchObject({ esFallback: true });
  });

  it("reporta y re-lanza cuando la edge function devuelve error genérico (5xx)", async () => {
    const edgeErr = Object.assign(new Error("edge-500"), { name: "Error" });
    mocks.invoke.mockResolvedValue({ data: null, error: edgeErr });

    await expect(fetchExchangeRates()).rejects.toBe(edgeErr);
    await flush();
    await vi.waitFor(() => expect(mocks.captureException).toHaveBeenCalled());

    expect(mocks.captureException).toHaveBeenCalledWith(
      edgeErr,
      expect.objectContaining({
        tags: expect.objectContaining({ feature: "exchange_rates", op: "edge_invoke" }),
      }),
    );
  });

  it("devuelve fallback sin reportar a Sentry cuando es FunctionsFetchError (red)", async () => {
    const fetchErr = Object.assign(new Error("Failed to send a request to the Edge Function"), {
      name: "FunctionsFetchError",
    });
    mocks.invoke.mockResolvedValue({ data: null, error: fetchErr });

    const res = await fetchExchangeRates();
    await flush();

    expect(res).toMatchObject({ usdMxn: 17.25, eurMxn: 18.5, esFallback: true });
    expect(mocks.captureException).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(mocks.addBreadcrumb).toHaveBeenCalled());
    expect(mocks.addBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({
        category: "exchange_rates",
        level: "warning",
      }),
    );
  });

  it("retorna tipos de cambio sin reportar en happy path", async () => {
    mocks.invoke.mockResolvedValue({ data: { usdMxn: 18, eurMxn: 19, fuente: "manual" }, error: null });
    const res = await fetchExchangeRates();
    await flush();
    expect(res).toMatchObject({ usdMxn: 18, eurMxn: 19, esFallback: false });
    expect(mocks.captureException).not.toHaveBeenCalled();
  });
});
