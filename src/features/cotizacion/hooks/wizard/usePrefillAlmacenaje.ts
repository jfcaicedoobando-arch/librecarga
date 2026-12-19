import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { useQuery } from "@tanstack/react-query";
import type { UseFormReturn } from "react-hook-form";
import type { CotizacionFormValues, FilaCostoLocal } from "@/features/cotizacion/types";
import { cotizaciones } from "@/features/cotizacion/queryKeys";
import { fetchPrefillAlmacenaje } from "@/features/cotizacion/services/prefillAlmacenaje";
import { NOTA_AUTO_ALMACENAJE } from "@/features/cotizacion/domain/buildCostosAlmacenaje";
import { ValidacionPricing } from "@/features/cotizacion/domain/ValidacionPricing";

const OPTS = { shouldDirty: true, shouldValidate: true } as const;

interface Deps {
  form: UseFormReturn<CotizacionFormValues>; organizationId: string | null | undefined;
  tarifaId: string | null; solicitudId: string | null; enabled: boolean;
  setCostos: Dispatch<SetStateAction<FilaCostoLocal[]>>;
}

export function usePrefillAlmacenaje({ form, organizationId, tarifaId, solicitudId, enabled, setCostos }: Deps) {
  const aplicadoKey = useRef<string | null>(null);
  const activo = enabled && Boolean(organizationId && tarifaId && solicitudId);
  const llave = activo ? `${organizationId}:${tarifaId}:${solicitudId}` : null;
  const q = useQuery({
    queryKey: cotizaciones.prefillAlmacenaje(organizationId, tarifaId, solicitudId),
    queryFn: () => fetchPrefillAlmacenaje(organizationId!, tarifaId!, solicitudId!),
    enabled: activo, retry: false, staleTime: 0, refetchOnMount: "always",
  });
  useEffect(() => {
    if (!activo || !llave || aplicadoKey.current === llave || q.isFetching || q.isError || !q.data) return;
    const p = q.data;
    aplicadoKey.current = llave;
    form.setValue("almacenajeTarifaId", tarifaId, OPTS);
    form.setValue("almacenajeFechaIngreso", p.ingreso, OPTS);
    form.setValue("almacenajeFechaSalida", p.salida, OPTS);
    form.setValue("almacenajeCantidad", p.cantidad, OPTS);
    form.setValue("almacenajeNotas", p.notas, OPTS);
    if (!form.getValues("pricingSolicitudId")) form.setValue("pricingSolicitudId", p.solicitudId, OPTS);
    if (p.commodity && !form.getValues("descripcionMercancia")) form.setValue("descripcionMercancia", p.commodity, OPTS);
    if (p.servicio === "Almacenaje") {
      form.setValue("modo", "Almacenaje", OPTS);
      form.setValue("tipo", "Nacional", OPTS);
      form.setValue("incoterm", "N/A", OPTS);
      form.setValue("monedaTarifa", p.moneda, OPTS);
      form.setValue("origen", p.proveedor, OPTS);
      form.setValue("destino", p.proveedor, OPTS);
      form.setValue("rutaTexto", `Almacenaje en ${p.proveedor}`, OPTS);
    }
    setCostos((prev) => [...prev.filter((c) => c.notas !== NOTA_AUTO_ALMACENAJE), ...p.costos]);
  }, [activo, llave, q.data, q.isError, q.isFetching, form, setCostos, tarifaId]);

  if (!activo) return null;
  if (q.isError) {
    if (q.error instanceof ValidacionPricing) return { estado: "validacion", mensaje: q.error.message } as const;
    return { estado: "error", reintentando: q.isFetching, reintentar: () => void q.refetch() } as const;
  }
  if (q.data && !q.isFetching) return null;
  return { estado: "cargando" } as const;
}
