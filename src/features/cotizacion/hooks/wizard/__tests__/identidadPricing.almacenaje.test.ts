import { renderHook, act } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { describe, expect, it, vi } from "vitest";
import { COTIZACION_FORM_DEFAULTS, type CotizacionFormValues } from "@/features/cotizacion/types";
import { identidadPricingCoincide, recordarIdentidadPricing } from "../identidadPricing";

const mocks = vi.hoisted(() => ({ fetchInicioTarifa: vi.fn() }));
vi.mock("@/pdf/emisor", () => ({ cargarEmisorDocumento: vi.fn().mockResolvedValue({ organizacionNombre: "Org", razonSocial: "Org SA" }) }));
vi.mock("@/features/catalogos/services", () => ({ fetchTiposContenedor: vi.fn().mockResolvedValue([]) }));
vi.mock("@/features/cotizacion/services/escalasTarifa", () => ({ fetchEscalasTarifa: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/features/cotizacion/services/handoverProgramado", () => ({ fetchInicioTarifa: mocks.fetchInicioTarifa }));

import { prepararDocumentoCotizacion } from "@/features/cotizacion/application/prepararDocumentoCotizacion";
import { makeCotizacionRow } from "@/test/fixtures/cotizacionFactory";

describe("identidadPricing con almacenajeTarifaId", () => {
  it("soporta almacenajeTarifaId cuando no hay tarifaId principal", () => {
    const { result } = renderHook(() => useForm<CotizacionFormValues>({
      defaultValues: { ...COTIZACION_FORM_DEFAULTS, clienteId: "cli-1", oportunidadId: "opp-1", almacenajeTarifaId: "alm-1" },
    }));
    act(() => recordarIdentidadPricing(result.current, "sol-1", "org-1"));
    expect(result.current.getValues("pricingSolicitudId")).toBe("sol-1");
    expect(result.current.getValues("pricingOrigen")).toEqual({
      solicitudId: "sol-1", organizationId: "org-1", clienteId: "cli-1", oportunidadId: "opp-1", tarifaId: "alm-1",
    });
    expect(identidadPricingCoincide(result.current.getValues())).toBe(true);
    act(() => result.current.setValue("almacenajeTarifaId", "alm-2"));
    expect(identidadPricingCoincide(result.current.getValues())).toBe(false);
  });

  it("prepararDocumentoCotizacion consulta fetchInicioTarifa usando almacenaje_tarifa_id si falta tarifa_id", async () => {
    mocks.fetchInicioTarifa.mockResolvedValueOnce("2099-01-01");
    const cot = makeCotizacionRow({ tarifa_id: null, almacenaje_tarifa_id: "alm-9" });
    const doc = await prepararDocumentoCotizacion(cot, 0.16);
    expect(mocks.fetchInicioTarifa).toHaveBeenCalledWith("alm-9");
    expect(doc.props.inicioTarifa).toBe("2099-01-01");
  });
});
