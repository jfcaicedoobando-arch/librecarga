import { useMemo, useState } from "react";
import { monedasPresentes } from "@/lib/aging/buckets";
import { sumarPorMoneda, sumarSaldos, type FilaAging, type TotalesAging } from "@/lib/aging/saldos";

export interface AgingPorMoneda<T> {
  monedas: string[];
  monedaActiva: string;
  setMoneda: (m: string) => void;
  rowsFiltradas: T[];
  totales: TotalesAging;
  totalesPorMoneda: Record<string, TotalesAging>;
}

export function useAgingPorMoneda<T extends FilaAging>(data: T[] | undefined): AgingPorMoneda<T> {
  const rows = useMemo(() => data ?? [], [data]);
  const monedas = useMemo(() => monedasPresentes(rows), [rows]);
  const [seleccion, setMoneda] = useState("MXN");
  const monedaActiva = monedas.includes(seleccion) ? seleccion : (monedas[0] ?? "MXN");
  const rowsFiltradas = useMemo(
    () => rows.filter((r) => r.moneda === monedaActiva),
    [rows, monedaActiva],
  );
  const totales = useMemo(() => sumarSaldos(rowsFiltradas), [rowsFiltradas]);
  const totalesPorMoneda = useMemo(() => sumarPorMoneda(rows), [rows]);

  return { monedas, monedaActiva, setMoneda, rowsFiltradas, totales, totalesPorMoneda };
}
