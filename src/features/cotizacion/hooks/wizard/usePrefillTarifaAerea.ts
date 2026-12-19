import { ValidacionPricing } from "@/features/cotizacion/domain/ValidacionPricing";
/** Aplica una sola vez la tarifa aérea o terrestre elegida en Pricing con el peso real y volumen de la solicitud. */
import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useWatch, type UseFormReturn } from "react-hook-form";
import type { CotizacionFormValues } from "@/features/cotizacion/types";
import { cotizaciones } from "@/features/cotizacion/queryKeys";
import { fetchPrefillTarifaAerea, type PrefillTarifaAerea } from "@/features/cotizacion/services/prefillTarifaAerea";
import { puedeRecordarIdentidadPricing, recordarIdentidadPricing } from "./identidadPricing";

const OPTS = { shouldDirty: true, shouldValidate: true } as const;

function acotarVigencia(form: UseFormReturn<CotizacionFormValues>, vigenteHasta: string) {
  const [y, m, d] = vigenteHasta.split("-").map(Number);
  const hasta = new Date(y, m - 1, d, 23, 59, 59, 999);
  const validez = form.getValues("validezPropuesta");
  if (validez && validez > hasta) form.setValue("validezPropuesta", hasta, OPTS);
}

function aplicarDatosTarifa(form: UseFormReturn<CotizacionFormValues>, p: PrefillTarifaAerea) {
  form.setValue("modo", p.modo, OPTS);
  if (p.tipoUnidad && !form.getValues("tipoUnidad")) form.setValue("tipoUnidad", p.tipoUnidad, OPTS);
  if (p.puntoIntermedio && !form.getValues("puntoIntermedio")) form.setValue("puntoIntermedio", p.puntoIntermedio, OPTS);
  form.setValue("monedaTarifa", p.moneda, OPTS);
  form.setValue("origen", p.origen, OPTS);
  form.setValue("destino", p.destino, OPTS);
  form.setValue("rutaTexto", `${p.origen} → ${p.destino}`, OPTS);
  if (p.pesoKg != null) form.setValue("pesoKg", p.pesoKg, OPTS);
  if (p.volumenM3 != null) form.setValue("volumenM3", p.volumenM3, OPTS);
  if (p.commodity && !form.getValues("descripcionMercancia")) form.setValue("descripcionMercancia", p.commodity, OPTS);
  acotarVigencia(form, p.vigenteHasta);
  if (p.modo === "Aéreo") form.setValue("banderasAereas", p.banderasAereas, OPTS);
  form.setValue("tarifaId", p.tarifaId, OPTS); // al final: dispara la carga automática de costos
}

export function usePrefillTarifaAerea(
  form: UseFormReturn<CotizacionFormValues>, organizationId: string | null | undefined,
  tarifaId: string | null, solicitudId: string | null, enabled: boolean,
) {
  const hechoKey = useRef<string | null>(null);
  const tarifaAplicadaKey = useRef<string | null>(null);
  const identidadKey = useRef<string | null>(null);
  const activo = enabled && Boolean(organizationId && tarifaId && solicitudId);
  const llave = activo ? `${organizationId}:${tarifaId}:${solicitudId}` : null;
  const [clienteId, oportunidadId, esProspecto] = useWatch({
    control: form.control, name: ["clienteId", "oportunidadId", "esProspecto"],
  });
  const q = useQuery({
    queryKey: cotizaciones.prefillTarifaAerea(organizationId, tarifaId, solicitudId),
    queryFn: () => fetchPrefillTarifaAerea(organizationId!, tarifaId!, solicitudId!),
    enabled: activo, retry: false, staleTime: 0, refetchOnMount: "always",
  });
  useEffect(() => {
    if (!activo || !llave || hechoKey.current === llave || q.isFetching || q.isError || !q.data) return;
    hechoKey.current = llave;
    if (form.getValues("tarifaId")) return; // nunca pisa una tarifa ya elegida
    aplicarDatosTarifa(form, q.data);
    tarifaAplicadaKey.current = llave;
    if (organizationId && solicitudId && !form.getValues("pricingSolicitudId") && puedeRecordarIdentidadPricing(form.getValues(), solicitudId)) {
      identidadKey.current = llave;
      recordarIdentidadPricing(form, solicitudId, organizationId);
    }
  }, [activo, llave, q.data, q.isError, q.isFetching, form, organizationId, solicitudId]);

  useEffect(() => {
    if (!activo || !llave || !organizationId || !solicitudId || q.isFetching || q.isError || !q.data) return;
    if (tarifaAplicadaKey.current !== llave || identidadKey.current === llave) return;
    const v = form.getValues();
    if (v.pricingSolicitudId) { identidadKey.current = llave; return; }
    if (!puedeRecordarIdentidadPricing(v, solicitudId)) return;
    identidadKey.current = llave;
    recordarIdentidadPricing(form, solicitudId, organizationId);
  }, [activo, llave, organizationId, solicitudId, clienteId, oportunidadId, esProspecto, form, q.data, q.isFetching, q.isError]);

  if (!activo) return null;
  if (q.isError) {
    if (q.error instanceof ValidacionPricing) return { estado: "validacion", mensaje: q.error.message } as const;
    return { estado: "error", reintentando: q.isFetching, reintentar: () => void q.refetch() } as const;
  }
  if (q.data && !q.isFetching) return null;
  return { estado: "cargando" } as const;
}
