import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { diasEstadia, type PeriodicidadAlmacenaje } from "@/features/almacenaje/domain/calculo";
import { fetchRecargosDeTarifa } from "@/features/costeo/services/topTarifas";
import {
  buildCostosAlmacenaje,
  esCantidadAlmacenajeValida,
} from "@/features/cotizacion/domain/buildCostosAlmacenaje";
import type { FilaCostoLocal } from "@/features/cotizacion/types";
import { cotizaciones } from "@/features/cotizacion/queryKeys";
import { useTarifaAlmacenaje } from "./useTarifaAlmacenaje";

interface Args {
  enabled: boolean;
  tarifaId: string | null | undefined;
  fechaIngreso: string | null | undefined;
  fechaSalida: string | null | undefined;
  cantidad: number | string | null | undefined;
  markup: number;
}

/** Calcula las filas esperadas de almacenaje a partir del Paso 1 y la tarifa vigente. */
export function useAlmacenajeAutoEsperado({
  enabled,
  tarifaId,
  fechaIngreso,
  fechaSalida,
  cantidad,
  markup,
}: Args): FilaCostoLocal[] {
  const { organizationId } = useOrgActiva();
  const { data: tarifa } = useTarifaAlmacenaje(enabled && tarifaId ? tarifaId : null);
  const { data: recargos } = useQuery({
    queryKey: cotizaciones.tarifaAlmacenajeRecargos(organizationId, tarifaId),
    queryFn: () => fetchRecargosDeTarifa(tarifaId!),
    enabled: Boolean(enabled && organizationId && tarifaId && tarifa),
  });

  return useMemo(() => {
    if (!tarifaId || !tarifa || !recargos) return [];
    const unidad = tarifa.almacenaje_unidad_cobro;
    const periodicidad = tarifa.almacenaje_periodicidad;
    if (!unidad || !periodicidad) return [];
    const dias = diasEstadia(fechaIngreso ?? "", fechaSalida ?? "");
    const cant = Number(cantidad);
    if (!dias || !esCantidadAlmacenajeValida(cant)) return [];
    return buildCostosAlmacenaje({
      tarifa: {
        id: tarifa.id,
        flete_base: tarifa.flete_base,
        minimo: tarifa.minimo,
        moneda: tarifa.moneda,
        proveedor: tarifa.proveedor?.nombre ?? "Almacén proveedor",
        unidad,
        periodicidad: periodicidad as PeriodicidadAlmacenaje,
      },
      recargos,
      markup,
      dias,
      cantidad: cant,
    });
  }, [tarifaId, tarifa, recargos, fechaIngreso, fechaSalida, cantidad, markup]);
}
