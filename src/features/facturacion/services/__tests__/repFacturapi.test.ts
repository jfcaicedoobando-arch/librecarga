import { describe, it, expect, vi, beforeEach } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));

import { emitirRep, cancelarRep, esRepYaTimbrado } from "../repFacturapi";
import { TimbradoRecuperacionError } from "../timbradoRecuperacion";
import { extractErrorDetails } from "@/lib/ui/errorDetailsExtract";

/** Simula lo que hace `supabase.functions.invoke` con status ≠ 2xx. */
function httpError(status: number, body: unknown) {
  return {
    message: "Edge Function returned a non-2xx status code",
    context: new Response(JSON.stringify(body), { status }),
  };
}

describe("repFacturapi service", () => {
  beforeEach(() => invoke.mockReset());

  it("emitirRep posts pago_id and returns timbrado payload", async () => {
    const payload = { uuid: "U", folio: 9, serie: "P", facturapi_id: "fx", pdf_url: "p", xml_url: "x" };
    invoke.mockResolvedValueOnce({ data: payload, error: null });
    await expect(emitirRep("p1")).resolves.toEqual(payload);
    expect(invoke).toHaveBeenCalledWith("facturapi-emitir-rep", { body: { pago_id: "p1" } });
  });

  it("emitirRep throws transport error", async () => {
    invoke.mockResolvedValueOnce({ data: null, error: { message: "net" } });
    await expect(emitirRep("p1")).rejects.toThrow("net");
  });

  it("emitirRep concatena issues", async () => {
    invoke.mockResolvedValueOnce({
      data: { error: "E", message: "Falló", issues: [{ field: "monto", message: "monto inválido" }] },
      error: null,
    });
    await expect(emitirRep("p1")).rejects.toThrow("Falló: monto inválido");
  });

  it("emitirRep falls back to error code", async () => {
    invoke.mockResolvedValueOnce({ data: { error: "E_CODE" }, error: null });
    await expect(emitirRep("p1")).rejects.toThrow("E_CODE");
  });

  it("cancelarRep envía motivo y sustituye_uuid", async () => {
    invoke.mockResolvedValueOnce({ data: { ok: true }, error: null });
    await expect(cancelarRep("p1", "01", "UUID")).resolves.toEqual({
      ok: true,
      pending: false,
      uncertain: false,
      cancellation_status: "accepted",
      message: null,
    });
    expect(invoke).toHaveBeenCalledWith("facturapi-cancelar-rep", {
      body: { pago_id: "p1", motivo: "01", sustituye_uuid: "UUID" },
    });
  });

  it("cancelarRep conserva el estado asíncrono de verificación", async () => {
    invoke.mockResolvedValueOnce({
      data: {
        ok: true,
        pending: true,
        cancellation_status: "verifying",
        message: "Cancelación enviada al SAT.",
      },
      error: null,
    });
    await expect(cancelarRep("p1", "02")).resolves.toEqual({
      ok: true,
      pending: true,
      uncertain: false,
      cancellation_status: "verifying",
      message: "Cancelación enviada al SAT.",
    });
  });

  it("cancelarRep propaga uncertain=true (timeout con verifying persistido)", async () => {
    invoke.mockResolvedValueOnce({
      data: {
        ok: true,
        pending: true,
        uncertain: true,
        cancellation_status: "verifying",
        message: "La solicitud fue enviada, pero FacturApi tardó en confirmar.",
      },
      error: null,
    });
    await expect(cancelarRep("p1", "02")).resolves.toEqual({
      ok: true,
      pending: true,
      uncertain: true,
      cancellation_status: "verifying",
      message: "La solicitud fue enviada, pero FacturApi tardó en confirmar.",
    });
  });

  it("cancelarRep propaga errores", async () => {
    invoke.mockResolvedValueOnce({ data: null, error: { message: "x" } });
    await expect(cancelarRep("p1", "02")).rejects.toThrow("x");
    invoke.mockResolvedValueOnce({ data: { error: "NO" }, error: null });
    await expect(cancelarRep("p1", "02")).rejects.toThrow("NO");
  });

  it("emitirRep traduce el 409 ya_timbrado_rep a mensaje en español (no el genérico del SDK)", async () => {
    invoke.mockResolvedValueOnce({
      data: null,
      error: httpError(409, { error: "ya_timbrado_rep", message: "Este pago ya tiene REP timbrado." }),
    });
    const err = await emitirRep("p1").catch((e: unknown) => e);
    expect(esRepYaTimbrado(err)).toBe(true);
    expect((err as Error).message).toBe("Este pago ya tiene REP timbrado.");
  });

  it("distingue un REP con reserva pendiente de uno ya timbrado", async () => {
    invoke.mockResolvedValueOnce({
      data: null,
      error: httpError(409, { error: "ya_timbrado_rep", claim_pendiente: true }),
    });
    const err = await emitirRep("p1").catch((e: unknown) => e);
    expect(esRepYaTimbrado(err) && err.claimPendiente).toBe(true);
  });

  it.each([
    { status: 500, code: "db_update_failed", pgCode: "55P03", seguro: "55P03" },
    { status: 409, code: "claim_perdido", pgCode: "dato privado", seguro: undefined },
  ])("preserva solo el diagnóstico seguro y pide recuperar ante $code", async ({ status, code, pgCode, seguro }) => {
    invoke.mockResolvedValueOnce({
      data: null,
      error: httpError(status, { error: code, pg_code: pgCode, detail: "detalle privado", message: "mensaje privado" }),
    });

    const err = await emitirRep("p1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TimbradoRecuperacionError);
    expect(err).toMatchObject({ fiscalCode: code, message: expect.stringContaining("En el historial de pagos, usa «Verificar y recuperar»") });
    expect((err as TimbradoRecuperacionError).persistenceCode).toBe(seguro);
    expect((err as Error).message).not.toMatch(/privado/);
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("no convierte un error de cancelación en recuperación de timbrado", async () => {
    invoke.mockResolvedValueOnce({ data: null, error: httpError(500, { error: "db_update_failed" }) });
    const err = await cancelarRep("p1", "02").catch((e: unknown) => e);
    expect(err).not.toBeInstanceOf(TimbradoRecuperacionError);
    expect((err as Error).message).toBe("db_update_failed");
  });

  it("emitirRep lee el cuerpo del 422 con las validaciones fiscales", async () => {
    invoke.mockResolvedValueOnce({
      data: null,
      error: httpError(422, {
        error: "validacion",
        message: "Datos fiscales incompletos",
        issues: [{ field: "regimen_fiscal", message: "régimen fiscal requerido" }],
      }),
    });
    const err = await emitirRep("p1").catch((e: unknown) => e);
    expect(esRepYaTimbrado(err)).toBe(false);
    expect((err as Error).message).toBe("Datos fiscales incompletos: régimen fiscal requerido");
  });

  it("cancelarRep también expone el mensaje real del backend", async () => {
    invoke.mockResolvedValueOnce({
      data: null,
      error: httpError(409, { error: "ya_cancelado", message: "El REP ya estaba cancelado." }),
    });
    await expect(cancelarRep("p1", "02")).rejects.toThrow("El REP ya estaba cancelado.");
  });

  it.each(["http", "data"])("emitirRep conserva diagnóstico REP desde %s sin reintentar", async (source) => {
    // Synthetic provider balance, not a claim about the real Sandbox response.
    const body = { error: "rep_resumen_divergente", message: "El saldo no coincide", moneda: "USD", tolerancia: 0.01,
      divergencias: ["Saldo anterior: local 1.00 vs proveedor 0.90"],
      local: { installment: 2, last_balance: 1, amount: 1, taxes: [] },
      proveedor: { installment: 2, last_balance: 0.9, amount: 1, currency: "USD", taxes: [] } };
    invoke.mockResolvedValueOnce(source === "http"
      ? { data: null, error: httpError(422, body) }
      : { data: body, error: null });
    const error = await emitirRep("p1").catch((value: unknown) => value);
    expect((error as Error).message).toBe(body.message);
    expect(extractErrorDetails(error).detallesSat?.resumenRep).toEqual({
      moneda: body.moneda, tolerancia: body.tolerancia, divergencias: body.divergencias, local: body.local, proveedor: body.proveedor,
    });
    expect(invoke).toHaveBeenCalledTimes(1);
  });
});
