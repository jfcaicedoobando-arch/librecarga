/**
 * Agregaciones puras (sin I/O) para el "Hueco de Facturación".
 *
 * v13.213.4 — Criterio basado en ETA (llegada) en vez de ETD (salida).
 */
import { sumarConceptosEnMxn, sumarConceptosEnUsd } from "@/features/facturacion/domain/proyeccionFacturacion";
import { tcConfiable } from "@/lib/financial/convertir";
import type { EmbarqueHuecoRow } from "./fetchSources";
import { diffDiasCalendario } from "@/lib/date/dateOnly";

import type { FilaHueco } from "../../types/huecoFacturacion";
export type { FilaHueco } from "../../types/huecoFacturacion";

export function diasDesde(fechaIso: string, hoy: Date): number {
  return diffDiasCalendario(fechaIso, hoy);
}

export function indexarVentas(
  rows: { embarque_id: string; total: number | null; moneda: string | null }[],
) {
  const map = new Map<string, { monto: number; moneda: string }[]>();
  for (const v of rows) {
    const list = map.get(v.embarque_id) ?? [];
    list.push({ monto: Number(v.total ?? 0), moneda: String(v.moneda ?? "MXN") });
    map.set(v.embarque_id, list);
  }
  return map;
}

export function construirFilaHueco(
  e: EmbarqueHuecoRow,
  ventasMap: Map<string, { monto: number; moneda: string }[]>,
  hoy: Date,
): FilaHueco | null {
  if (!e.eta) return null;
  // Ola 9 · M5 / R3 FIN-M8: sin TC válido (> 1) NO se asume 1 MXN = 1 USD/EUR.
  // Se marca la fila como `sin_tc` y las conversiones usan 0 para no inventar pesos.
  const tcUsd = tcConfiable(e.tipo_cambio_usd) ?? 0;
  const tcEur = tcConfiable(e.tipo_cambio_eur) ?? 0;
  const ventas = ventasMap.get(e.id) ?? [];
  // RG14 (Ola 3): "Sin TC" sólo si hay conceptos en moneda extranjera sin el TC
  // correspondiente; un embarque 100% MXN no lo necesita.
  const requiereUsd = ventas.some((x) => x.moneda?.toUpperCase() === "USD");
  const requiereEur = ventas.some((x) => x.moneda?.toUpperCase() === "EUR");
  return {
    embarque_id: e.id,
    expediente: e.expediente ?? "",
    cliente_nombre: e.cliente_nombre ?? "",
    operador: e.operador ?? "",
    etd: e.etd,
    eta: e.eta,
    bl_master: e.bl_master ?? null,
    bl_house: e.bl_house ?? null,
    diasDesdeEta: diasDesde(e.eta, hoy),
    ventaMxn: sumarConceptosEnMxn(ventas, tcUsd, tcEur),
    ventaUsd: sumarConceptosEnUsd(ventas, tcUsd, tcEur),
    sin_tc: (requiereUsd && tcUsd === 0) || (requiereEur && tcEur === 0),
  };
}
