import { useState } from "react";
import { renderHook, waitFor } from "@testing-library/react";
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
