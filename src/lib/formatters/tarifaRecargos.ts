import { formatCurrency } from "@/lib/formatters/numbers";

export interface RecargoParaResumen {
  monto?: number | string | null;
  moneda?: string | null;
  incluido_en_total?: boolean | null;
}

export interface RecargosResumen {
  texto: string;
  fxIncompleto: boolean;
}

/**
 * Formatea el resumen de recargos incluidos en el total comparable.
 * Cuando hay monedas distintas a la del flete base, muestra el desglose por
 * moneda y la equivalencia normalizada (o marca TC pendiente si falta FX).
 */
export function formatRecargosResumen(tarifa: {
  moneda?: string | null;
  recargos_total?: number | null;
  recargos?: readonly RecargoParaResumen[];
  fx_incompleto?: boolean;
}): RecargosResumen {
  const monedaBase = (tarifa.moneda || "USD").toUpperCase();
  const incluidos = (tarifa.recargos ?? []).filter((r) => r.incluido_en_total);
  const porMoneda = new Map<string, number>();
  for (const r of incluidos) {
    const mon = (r.moneda || monedaBase).toUpperCase();
    porMoneda.set(mon, (porMoneda.get(mon) ?? 0) + Number(r.monto || 0));
  }
  const requiereDesglose =
    porMoneda.size > 1 || (porMoneda.size === 1 && !porMoneda.has(monedaBase));

  if (!requiereDesglose) {
    return {
      texto: formatCurrency(Number(tarifa.recargos_total || 0), monedaBase),
      fxIncompleto: Boolean(tarifa.fx_incompleto),
    };
  }

  const desglose = [...porMoneda.entries()]
    .map(([m, total]) => formatCurrency(total, m))
    .join(" + ");

  if (tarifa.fx_incompleto) {
    return { texto: desglose, fxIncompleto: true };
  }

  return {
    texto: `${desglose} (≈ ${formatCurrency(Number(tarifa.recargos_total || 0), monedaBase)})`,
    fxIncompleto: false,
  };
}
