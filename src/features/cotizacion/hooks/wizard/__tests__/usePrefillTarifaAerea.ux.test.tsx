import { ValidacionPricing } from "@/features/cotizacion/domain/ValidacionPricing";
import type { PropsWithChildren } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CotizacionFormValues } from "@/features/cotizacion/types";
import { fetchPrefillTarifaAerea, type PrefillTarifaAerea } from "@/features/cotizacion/services/prefillTarifaAerea";
import { usePrefillTarifaAerea } from "../usePrefillTarifaAerea";

vi.mock("@/features/cotizacion/services/prefillTarifaAerea", () => ({ fetchPrefillTarifaAerea: vi.fn() }));

const tarifa: PrefillTarifaAerea = {
  tarifaId: "tarifa-pricing", moneda: "USD", modo: "Aéreo", origen: "MEX", destino: "LAX",
  vigenteHasta: "2026-12-10", pesoKg: 50, volumenM3: 1, commodity: "Carga sintética",
  tipoUnidad: null, puntoIntermedio: null,
  banderasAereas: { baterias_litio: false, known_shipper: true, tipo_aeronave: "CAO" },
};

function mostrar(cache?: PrefillTarifaAerea) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (cache) client.setQueryData(["cotizacion", "prefill-tarifa-aerea", "org-prueba", tarifa.tarifaId, "solicitud-prueba"], cache);
  const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => {
    const form = useForm<CotizacionFormValues>({ defaultValues: { tarifaId: null } });
    return { form, prefill: usePrefillTarifaAerea(form, "org-prueba", tarifa.tarifaId, "solicitud-prueba", true) };
  }, { wrapper });
}

beforeEach(() => vi.mocked(fetchPrefillTarifaAerea).mockReset());

describe("estado de precarga de una tarifa de Pricing", () => {
  it("descarta la tarifa en caché si ya no cubre la carga y explica cómo proceder", async () => {
    vi.mocked(fetchPrefillTarifaAerea).mockRejectedValueOnce(new ValidacionPricing("Elige otra tarifa en Pricing."));
    const { result } = mostrar(tarifa);
    await waitFor(() => expect(result.current.prefill).toEqual({ estado: "validacion", mensaje: "Elige otra tarifa en Pricing." }));
    expect(result.current.form.getValues("tarifaId")).toBeNull();
    expect(fetchPrefillTarifaAerea).toHaveBeenCalledOnce();
  });

  it.each([false, true])("recupera el fallo y respeta una tarifa manual (existente: %s)", async (manual) => {
    vi.mocked(fetchPrefillTarifaAerea).mockRejectedValueOnce(new Error("Red de prueba")).mockResolvedValueOnce(tarifa);
    const { result } = mostrar();
    expect(result.current.prefill?.estado).toBe("cargando");
    await waitFor(() => expect(result.current.prefill?.estado).toBe("error"));
    const error = result.current.prefill;
    if (error?.estado !== "error") throw new Error("Se esperaba un error recuperable");
    if (manual) act(() => result.current.form.setValue("tarifaId", "tarifa-manual"));
    await act(async () => error.reintentar());
    await waitFor(() => expect(result.current.prefill).toBeNull());
    expect(result.current.form.getValues("tarifaId")).toBe(manual ? "tarifa-manual" : tarifa.tarifaId);
    if (!manual) expect(result.current.form.getValues("banderasAereas")).toEqual(tarifa.banderasAereas);
    expect(vi.mocked(fetchPrefillTarifaAerea).mock.calls).toEqual([
      ["org-prueba", tarifa.tarifaId, "solicitud-prueba"], ["org-prueba", tarifa.tarifaId, "solicitud-prueba"],
    ]);
  });

  it("puebla pricingOrigen y pricingSolicitudId al aplicar tarifa aérea con destinatario y oportunidad", async () => {
    vi.mocked(fetchPrefillTarifaAerea).mockResolvedValueOnce(tarifa);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => {
      const form = useForm<CotizacionFormValues>({
        defaultValues: { tarifaId: null, esProspecto: false, clienteId: "cli-1", oportunidadId: "opp-1" },
      });
      usePrefillTarifaAerea(form, "org-prueba", tarifa.tarifaId, "solicitud-prueba", true);
      return form;
    }, { wrapper });
    await waitFor(() => expect(result.current.getValues("pricingSolicitudId")).toBe("solicitud-prueba"));
    expect(result.current.getValues("pricingOrigen")).toEqual({
      solicitudId: "solicitud-prueba",
      organizationId: "org-prueba",
      clienteId: "cli-1",
      oportunidadId: "opp-1",
      tarifaId: tarifa.tarifaId,
    });
  });

  it("re-aplica cuando cambia la llave compuesta org:tarifa:solicitud", async () => {
    const otra: PrefillTarifaAerea = { ...tarifa, tarifaId: "tarifa-2", origen: "GDL" };
    vi.mocked(fetchPrefillTarifaAerea).mockResolvedValueOnce(tarifa).mockResolvedValueOnce(otra);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result, rerender } = renderHook(
      ({ tid }: { tid: string }) => {
        const form = useForm<CotizacionFormValues>({ defaultValues: { tarifaId: null, esProspecto: false, clienteId: "", oportunidadId: "" } });
        usePrefillTarifaAerea(form, "org-prueba", tid, "solicitud-prueba", true);
        return form;
      },
      { wrapper, initialProps: { tid: tarifa.tarifaId } },
    );
    await waitFor(() => expect(result.current.getValues("tarifaId")).toBe(tarifa.tarifaId));
    act(() => result.current.setValue("tarifaId", null));
    rerender({ tid: "tarifa-2" });
    await waitFor(() => expect(result.current.getValues("tarifaId")).toBe("tarifa-2"));
    expect(result.current.getValues("origen")).toBe("GDL");
  });
});
