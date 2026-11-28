import { factorEntreMonedas, type TiposCambio } from "@/lib/financial/convertir";
import { multiplyMoney, sumarMontos } from "@/lib/financial/financialUtils";
import type { CosteoTarifaRecargo } from "@/features/costeo/types";

export interface ComparableTarifaResult {
  recargos_total: number;
  total_comparable: number;
  fx_incompleto: boolean;
}

/**
 * Suma los recargos `incluido_en_total` normalizados a la moneda del flete base
 * usando tipos de cambio DOF vigentes. Si falta TC confiable para convertir
 * un recargo en otra moneda, se excluye del comparable y marca `fx_incompleto`.
 */
export function calcularTotalComparableTarifa(
  fleteBase: number | string | null | undefined,
  monedaBase: string | null | undefined,
  recargos: readonly CosteoTarifaRecargo[],
  tc: TiposCambio = {},
): ComparableTarifaResult {
  const base = Number(fleteBase || 0);
  const monBase = (monedaBase || "USD").toUpperCase();
  const convertidos: number[] = [];
  let fxIncompleto = false;

  for (const r of recargos) {
    if (!r.incluido_en_total) continue;
    const monto = Number(r.monto || 0);
    const monRecargo = (r.moneda || monBase).toUpperCase();
    if (monRecargo === monBase) {
      convertidos.push(monto);
      continue;
    }
    const factor = factorEntreMonedas(monRecargo, monBase, tc);
    if (factor === null) {
      fxIncompleto = true;
      continue;
    }
    convertidos.push(multiplyMoney(monto, factor));
  }

  const recargos_total = sumarMontos(convertidos);
  return {
    recargos_total,
    total_comparable: sumarMontos([base, recargos_total]),
    fx_incompleto: fxIncompleto,
  };
}
