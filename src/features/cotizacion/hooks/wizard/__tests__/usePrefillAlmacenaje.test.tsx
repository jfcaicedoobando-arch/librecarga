import { useState } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { beforeEach, expect, it, vi } from "vitest";
import { createWrapper } from "@/test/utils/queryWrapper";
import { COTIZACION_FORM_DEFAULTS, type CotizacionFormValues, type FilaCostoLocal } from "@/features/cotizacion/types";
import { usePrefillAlmacenaje } from "../usePrefillAlmacenaje";

const fetchPrefill = vi.hoisted(() => vi.fn());
vi.mock("@/features/cotizacion/services/prefillAlmacenaje", () => ({
  fetchPrefillAlmacenaje: (...args: unknown[]) => fetchPrefill(...args),
}));

const payload = (tarifa: string, proveedor: string) => ({
  solicitudId: `sol-${tarifa}`,
  servicio: "Almacenaje",
  ingreso: "2027-01-01",
  salida: "2027-01-02",
  cantidad: 1.5,
  notas: `Nota ${tarifa}`,
  commodity: "",
  proveedor,
  moneda: "MXN" as const,
  costos: [],
});

beforeEach(() => fetchPrefill.mockReset());

it("re-aplica el prefill cuando cambia la llave org:tarifa:solicitud", async () => {
  fetchPrefill
    .mockResolvedValueOnce(payload("t1", "Almacén Uno"))
    .mockResolvedValueOnce(payload("t2", "Almacén Dos"));

  const { result, rerender } = renderHook(
    ({ orgId, tarifaId, solicitudId }: { orgId: string; tarifaId: string; solicitudId: string }) => {
      const form = useForm<CotizacionFormValues>({ defaultValues: COTIZACION_FORM_DEFAULTS });
      const [, setCostos] = useState<FilaCostoLocal[]>([]);
      const estado = usePrefillAlmacenaje({
        form, organizationId: orgId, tarifaId, solicitudId, enabled: true, setCostos,
      });
      return { form, estado };
    },
    { wrapper: createWrapper(), initialProps: { orgId: "org-1", tarifaId: "t1", solicitudId: "s1" } },
  );

  await waitFor(() => expect(result.current.form.getValues("almacenajeTarifaId")).toBe("t1"));
  expect(result.current.form.getValues("almacenajeNotas")).toBe("Nota t1");

  rerender({ orgId: "org-1", tarifaId: "t2", solicitudId: "s1" });
  await waitFor(() => expect(result.current.form.getValues("almacenajeTarifaId")).toBe("t2"));
  expect(result.current.form.getValues("almacenajeNotas")).toBe("Nota t2");
  expect(fetchPrefill).toHaveBeenCalledTimes(2);
});

it("puebla pricingOrigen y pricingSolicitudId con almacenajeTarifaId cuando hay destinatario y oportunidad", async () => {
  fetchPrefill.mockResolvedValueOnce(payload("t-alm", "Almacén Central"));
  const { result } = renderHook(
    () => {
      const form = useForm<CotizacionFormValues>({
        defaultValues: { ...COTIZACION_FORM_DEFAULTS, clienteId: "cli-1", oportunidadId: "opp-1" },
      });
      const [, setCostos] = useState<FilaCostoLocal[]>([]);
      usePrefillAlmacenaje({
        form, organizationId: "org-1", tarifaId: "t-alm", solicitudId: "sol-t-alm", enabled: true, setCostos,
      });
      return form;
    },
    { wrapper: createWrapper() },
  );
  await waitFor(() => expect(result.current.getValues("pricingSolicitudId")).toBe("sol-t-alm"));
  expect(result.current.getValues("pricingOrigen")).toEqual({
    solicitudId: "sol-t-alm",
    organizationId: "org-1",
    clienteId: "cli-1",
    oportunidadId: "opp-1",
    tarifaId: "t-alm",
  });
});

it("espera a que clienteId y oportunidadId lleguen antes de fijar pricingOrigen y respeta un origen previo", async () => {
  fetchPrefill.mockResolvedValueOnce(payload("t-alm", "Almacén Sur")).mockResolvedValueOnce(payload("t-comb", "Almacén Comb"));
  const { result } = renderHook(
    () => {
      const form = useForm<CotizacionFormValues>({ defaultValues: COTIZACION_FORM_DEFAULTS });
      const [, setCostos] = useState<FilaCostoLocal[]>([]);
      usePrefillAlmacenaje({
        form, organizationId: "org-1", tarifaId: "t-alm", solicitudId: "sol-t-alm", enabled: true, setCostos,
      });
      return form;
    },
    { wrapper: createWrapper() },
  );
  await waitFor(() => expect(result.current.getValues("almacenajeTarifaId")).toBe("t-alm"));
  expect(result.current.getValues("pricingSolicitudId")).toBeNull();
  act(() => {
    result.current.setValue("clienteId", "cli-2");
    result.current.setValue("oportunidadId", "opp-2");
  });
  await waitFor(() => expect(result.current.getValues("pricingSolicitudId")).toBe("sol-t-alm"));
  expect(result.current.getValues("pricingOrigen")?.tarifaId).toBe("t-alm");
});

it("no sobrescribe una tarifa de almacenaje ya restaurada en el formulario", async () => {
  fetchPrefill.mockResolvedValueOnce(payload("t-nuevo", "Almacén Nuevo"));
  const setCostos = vi.fn();
  const { result } = renderHook(
    () => {
      const form = useForm<CotizacionFormValues>({
        defaultValues: { ...COTIZACION_FORM_DEFAULTS, almacenajeTarifaId: "t-draft", almacenajeNotas: "Draft" },
      });
      usePrefillAlmacenaje({
        form, organizationId: "org-1", tarifaId: "t-nuevo", solicitudId: "s1", enabled: true, setCostos,
      });
      return form;
    },
    { wrapper: createWrapper() },
  );
  await waitFor(() => expect(fetchPrefill).toHaveBeenCalledTimes(1));
  await new Promise((r) => setTimeout(r, 20));
  expect(result.current.getValues("almacenajeTarifaId")).toBe("t-draft");
  expect(result.current.getValues("almacenajeNotas")).toBe("Draft");
  expect(setCostos).not.toHaveBeenCalled();
});
