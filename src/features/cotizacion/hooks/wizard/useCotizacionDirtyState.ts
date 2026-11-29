import { useRef } from "react";
import type { ConceptoVentaCotizacion, FilaCostoLocal } from "@/features/cotizacion/types";

interface DirtyArgs {
  isFormDirty: boolean;
  costosInternos: FilaCostoLocal[];
  conceptosUSD: ConceptoVentaCotizacion[];
  conceptosMXN: ConceptoVentaCotizacion[];
  tipoCambioUsd: number | null;
  msdsFile: File | null;
}

function firmaEstadoExtra(a: Omit<DirtyArgs, "isFormDirty">) {
  return JSON.stringify({
    costos: a.costosInternos,
    usd: a.conceptosUSD,
    mxn: a.conceptosMXN,
    tc: a.tipoCambioUsd,
    msds: a.msdsFile ? `${a.msdsFile.name}:${a.msdsFile.size}` : null,
  });
}

/** Detecta cambios en RHF y en estados de Pasos 2 y 3 fuera de RHF. */
export function useCotizacionDirtyState(args: DirtyArgs): boolean {
  const { isFormDirty, ...rest } = args;
  const firmaActual = firmaEstadoExtra(rest);
  const baselineRef = useRef(firmaActual);
  return isFormDirty || firmaActual !== baselineRef.current;
}
