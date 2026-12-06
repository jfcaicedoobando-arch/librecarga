// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { UseFormReturn } from "react-hook-form";
import type { CotizacionFormValues } from "@/features/cotizacion/types";
import { useVinculoCrmPaso1 } from "../useVinculoCrmPaso1";

const mocks = vi.hoisted(() => ({
  vincularClientePricing: vi.fn(),
  vincularCrmTrasCrear: vi.fn(),
  notifyError: vi.fn(),
  notifyWarning: vi.fn(),
}));

vi.mock("@/features/cotizacion/services/wizard/vincularClientePricing", () => ({
  vincularClientePricing: mocks.vincularClientePricing,
}));
vi.mock("../handlePaso1Crm", () => ({
  vincularCrmTrasCrear: mocks.vincularCrmTrasCrear,
}));
vi.mock("@/lib/ui/appFeedback", () => ({
  notifyError: mocks.notifyError,
  notifyWarning: mocks.notifyWarning,
}));
vi.mock("@/lib/auth/authOperationScope", () => ({
  captureAuthOperationScope: () => ({ isCurrent: () => true }),
}));

function makeForm(values: Partial<CotizacionFormValues>) {
  const state = { ...values } as CotizacionFormValues;
  return {
    getValues: ((k?: keyof CotizacionFormValues) => (k ? state[k] : state)) as UseFormReturn<CotizacionFormValues>["getValues"],
    setValue: vi.fn((k: keyof CotizacionFormValues, val: unknown) => {
      (state as unknown as Record<string, unknown>)[k as string] = val;
    }) as unknown as UseFormReturn<CotizacionFormValues>["setValue"],
  } as unknown as UseFormReturn<CotizacionFormValues>;
}

describe("useVinculoCrmPaso1 — cliente existente con oportunidad sin Pricing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.vincularCrmTrasCrear.mockResolvedValue({
      oportunidadId: "op-1",
      leadId: null,
      updatedAt: "2026-12-06T00:00:00Z",
      avisoActividad: null,
    });
  });

  it("usa vincularCrmTrasCrear (no vincularClientePricing) cuando no hay pricingSolicitudId", async () => {
    const values = {
      esProspecto: false,
      clienteId: "cli-1",
      oportunidadId: "op-1",
      leadId: "",
      pricingSolicitudId: "",
      tarifaId: "",
    } as unknown as CotizacionFormValues;
    const form = makeForm(values);
    const updateCotizacion = { resincronizarSello: vi.fn() };

    const { result } = renderHook(() => useVinculoCrmPaso1(form, updateCotizacion, null));
    let ok = false;
    await act(async () => {
      ok = await result.current.vincularCrm("cot-1", values);
    });

    expect(ok).toBe(true);
    expect(mocks.vincularClientePricing).not.toHaveBeenCalled();
    expect(mocks.vincularCrmTrasCrear).toHaveBeenCalledWith("cot-1", values);
    expect(updateCotizacion.resincronizarSello).toHaveBeenCalledWith("2026-12-06T00:00:00Z");
  });
});
