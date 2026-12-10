/**
 * Rango de fecha para Estado de Cuenta con presets (Últimos 30d, Este mes,
 * Trimestre, Este año, Histórico). Se sincroniza a querystring `?desde=&hasta=`
 * siguiendo el patrón de `useFacturacionDateRange`.
 */
import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";
import { todayLocalISO, todayLocalISOPlus } from "@/lib/date/today";

export type PresetRango = "30d" | "mes" | "trimestre" | "anio" | "historico";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function parseIso(v: string | null): string | null {
  return v && ISO_DATE.test(v) ? v : null;
}

export function rangoDePreset(preset: PresetRango): { desde: string | null; hasta: string | null } {
  if (preset === "historico") return { desde: null, hasta: null };
  const ahora = new Date();
  const hasta = todayLocalISO(ahora);
  // El servicio incluye los dos límites del periodo de emisión.
  if (preset === "30d") return { desde: todayLocalISOPlus(-29, ahora), hasta };
  const [anio, mes] = hasta.split("-");
  const trimestre = Math.floor((Number(mes) - 1) / 3) * 3 + 1;
  const inicio = preset === "mes" ? mes : preset === "trimestre" ? String(trimestre).padStart(2, "0") : "01";
  return { desde: anio + "-" + inicio + "-01", hasta };
}

export function useEstadoCuentaDateRange(defaultPreset: PresetRango = "30d") {
  const [params, setParams] = useSearchParams();
  const desde = parseIso(params.get("desde"));
  const hasta = parseIso(params.get("hasta"));
  const presetActivo = (params.get("preset") as PresetRango | null) ?? null;

  const isDefault = !desde && !hasta && !presetActivo;
  const efectivo = useMemo(() => {
    if (isDefault) return rangoDePreset(defaultPreset);
    return { desde, hasta };
  }, [isDefault, defaultPreset, desde, hasta]);

  const aplicarPreset = useCallback(
    (preset: PresetRango) => {
      const r = rangoDePreset(preset);
      const next = new URLSearchParams(params);
      next.set("preset", preset);
      if (r.desde) next.set("desde", r.desde); else next.delete("desde");
      if (r.hasta) next.set("hasta", r.hasta); else next.delete("hasta");
      setParams(next, { replace: true });
    },
    [params, setParams],
  );

  const limpiar = useCallback(() => {
    const next = new URLSearchParams(params);
    next.delete("desde");
    next.delete("hasta");
    next.delete("preset");
    setParams(next, { replace: true });
  }, [params, setParams]);

  return {
    desde: efectivo.desde,
    hasta: efectivo.hasta,
    presetActivo: presetActivo ?? (isDefault ? defaultPreset : null),
    aplicarPreset,
    limpiar,
  };
}
