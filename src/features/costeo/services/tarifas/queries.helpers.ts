/**
 * Helpers de mapeo y resolución DOF para `queries.ts` de tarifas marítimas.
 */
import type { CosteoTarifa, CosteoTarifaRecargo, CosteoTarifaRow } from "@/features/costeo/types";
import { calcularTotalComparableTarifa } from "@/features/costeo/domain/totalComparable";
import { fetchHistorialTcDof } from "@/features/catalogos/services/tipoCambioDof";
import type { TiposCambio } from "@/lib/financial/convertir";

/** Puerto con identidad completa (Etapa 2): nombre + UN/LOCODE + país. */
export interface RawPuerto {
  name: string;
  code: string | null;
  country: string | null;
}

export interface RawRow extends CosteoTarifa {
  costeo_agentes?: { nombre: string } | null;
  navieras?: { name: string } | null;
  tipos_contenedor?: { name: string } | null;
  costeo_rutas?: {
    puerto_origen?: RawPuerto | null;
    puerto_destino?: RawPuerto | null;
  } | null;
  recargos?: CosteoTarifaRecargo[];
}

export interface RawResumenRow {
  id: string;
  vigente_desde: string | null;
  vigente_hasta: string | null;
  navieras?: { name: string } | null;
  tipos_contenedor?: { name: string } | null;
  costeo_rutas?: {
    puerto_origen?: RawPuerto | null;
    puerto_destino?: RawPuerto | null;
  } | null;
}

function idPuerto(p?: RawPuerto | null) {
  return {
    nombre: p?.name ?? "—",
    code: p?.code ?? null,
    country: p?.country ?? null,
  };
}

/**
 * Identidad de puertos (Etapa 2) normalizada en un solo lugar: mantiene
 * `mapRow`/`fetchTarifasResumen` por debajo del límite de complejidad.
 */
export function identidadPuertos(ruta?: {
  puerto_origen?: RawPuerto | null;
  puerto_destino?: RawPuerto | null;
} | null) {
  const o = idPuerto(ruta?.puerto_origen);
  const d = idPuerto(ruta?.puerto_destino);
  return {
    puerto_origen_nombre: o.nombre,
    puerto_origen_code: o.code,
    puerto_origen_country: o.country,
    puerto_destino_nombre: d.nombre,
    puerto_destino_code: d.code,
    puerto_destino_country: d.country,
  };
}

export function mapRow(r: RawRow, tc: TiposCambio = {}): CosteoTarifaRow {
  const recargos = r.recargos ?? [];
  const { recargos_total, total_comparable, fx_incompleto } = calcularTotalComparableTarifa(
    r.flete_base,
    r.moneda,
    recargos,
    tc,
  );
  return {
    ...r,
    agente_nombre: r.costeo_agentes?.nombre ?? "—",
    naviera_nombre: r.navieras?.name ?? "—",
    tipo_contenedor_nombre: r.tipos_contenedor?.name ?? "—",
    ...identidadPuertos(r.costeo_rutas),
    recargos,
    recargos_total,
    total_comparable,
    fx_incompleto,
  };
}

type TarifaConRecargos = {
  moneda?: string | null;
  recargos?: readonly CosteoTarifaRecargo[];
};

function requiereTcDof(rows: readonly TarifaConRecargos[]): boolean {
  return rows.some((r) => {
    const monBase = (r.moneda || "USD").toUpperCase();
    return (r.recargos ?? []).some(
      (x) => x.incluido_en_total && (x.moneda || monBase).toUpperCase() !== monBase,
    );
  });
}

export async function resolverTasasDof(rows: readonly TarifaConRecargos[], tc?: TiposCambio): Promise<TiposCambio> {
  if (tc) return tc;
  if (!requiereTcDof(rows)) return {};
  try {
    const hist = await fetchHistorialTcDof(1);
    const fila = hist[0];
    if (!fila) return {};
    return {
      usd: Number(fila.usd_mxn) > 1 ? Number(fila.usd_mxn) : null,
      eur: fila.eur_mxn != null && Number(fila.eur_mxn) > 1 ? Number(fila.eur_mxn) : null,
    };
  } catch {
    return {};
  }
}
