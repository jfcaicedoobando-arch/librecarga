import { act, renderHook } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { expect, it, vi } from "vitest";
import type { CotizacionFormValues } from "@/features/cotizacion/types";
import { makeTopRow } from "@/features/costeo/services/__tests__/tarifaVigente.fixture";
import { aplicarRespuestaPricing } from "../aplicarRespuestaPricing";

vi.mock("../aplicarTarifaAlForm", () => ({ aplicarTarifaAlForm: vi.fn() }));

it("precarga valores faltantes con su tipo y respeta la captura comercial", () => {
  const { result } = renderHook(() => useForm<CotizacionFormValues>({
    defaultValues: { descripcionMercancia: "", pesoKg: 0, notas: "Captura del vendedor", tipoEmbarque: "LCL" },
  }));
  act(() => aplicarRespuestaPricing(result.current, makeTopRow(), {
    incoterm: "FOB", cantidad: null, servicio: "Marítimo", tipo_carga: null,
    commodity: " Carga ", peso: "2", unidad_medida: "t", notas: "De la solicitud",
  }));
  expect(result.current.getValues()).toMatchObject({
    descripcionMercancia: "Carga", pesoKg: 2000, notas: "Captura del vendedor", incoterm: "FOB",
  });
});
