import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { hoyMx } from "@/lib/date/mx";
import { fechaVigenciaCarga } from "@/lib/date/fechaVigenciaCarga";
import {
  aplicarTarifaTarifario, costeoQueryKeys, listarCargos,
  listarTarifasTarifario, tarifasCoincidentes,
} from "@/features/costeo";
import { useInvalidarSolicitud } from "./useInvalidarSolicitud";
import { crmPricingKeys } from "../queryKeys.performance";
import type { SolicitudPricingRow } from "../services/pricing/tiposPricing";

export function useOpcionesTarifario(s: SolicitudPricingRow) {
  const qc = useQueryClient();
  const invalidar = useInvalidarSolicitud();
  const hoy = hoyMx();
  // Una selección existente conserva su consulta; las nuevas usan el día de carga.
  const fecha = s.tarifa_tarifario_id ? hoy : fechaVigenciaCarga(s.fecha_tentativa_carga, hoy);
  const orgId = s.organization_id ?? null;
  const tarifas = useQuery({
    queryKey: costeoQueryKeys.tarifario.tarifasPorFecha("cotizables", orgId, fecha === hoy ? undefined : fecha),
    queryFn: () => listarTarifasTarifario("cotizables", fecha, orgId),
  });
  const esFob = (s.incoterm ?? "").toUpperCase() === "FOB";
  const fob = useQuery({ queryKey: costeoQueryKeys.tarifario.cargos("fob"), queryFn: () => listarCargos("fob"), enabled: esFob });
  const locales = useQuery({ queryKey: costeoQueryKeys.tarifario.cargos("locales"), queryFn: () => listarCargos("locales") });
  const [busy, setBusy] = useState<string | null>(null);
  const elegida = s.tarifa_tarifario_id;
  const opciones = useMemo(() => elegida
    ? (tarifas.data ?? []).filter((t) => t.id === elegida)
    : tarifasCoincidentes(s, tarifas.data ?? [], hoy), [s, elegida, tarifas.data, hoy]);

  const elegir = async (id: string): Promise<boolean> => {
    setBusy(id);
    try {
      const tarifa = tarifas.data?.find((t) => t.id === id);
      if (!tarifa || tarifasCoincidentes(s, [tarifa], hoy).length === 0) {
        throw new Error("LC_PRICING_TARIFA_INCOMPATIBLE");
      }
      await aplicarTarifaTarifario(s.id, id);
      notifySuccess(undefined, { title: "Opción guardada en la solicitud" });
      await Promise.all([
        invalidar(s.id, s.oportunidad_id),
        qc.invalidateQueries({ queryKey: crmPricingKeys.opciones(s.id), exact: true }),
        qc.invalidateQueries({ queryKey: crmPricingKeys.tarifasRespuesta(s.id), exact: true }),
      ]);
      return true;
    } catch (error) {
      notifyError(undefined, {
        title: "No se pudo guardar la opción. Verifica el tipo de contenedor y la vigencia de la tarifa.",
        error, method: "CRM_APLICAR_TARIFA_TARIFARIO",
      });
      return false;
    } finally { setBusy(null); }
  };

  return { opciones, elegida, esFob, cargosFob: fob.data ?? [], cargosLocales: locales.data ?? [],
    isLoading: tarifas.isLoading, isError: tarifas.isError,
    isFetching: tarifas.isFetching, reintentar: tarifas.refetch, busy, elegir };
}
