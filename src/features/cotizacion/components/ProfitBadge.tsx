import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { MargenBadge } from "@/components/shared/MargenBadge";
import { Hint } from "@/components/shared/Hint";
import { formatPercent } from "@/lib/formatters";
import { UMBRAL_MARGEN_COTIZACION } from "@/lib/ui/margen";

/**
 * Badges de rentabilidad compartidos por Cotización y Profit.
 * Usa las variantes semánticas AA de `<Badge />` y mantiene USD y MXN separados.
 */

const UMBRAL_SANO_USD = UMBRAL_MARGEN_COTIZACION.GOOD;
const UMBRAL_SANO_MXN = 10;

export function ProfitBadge({
  porcentaje,
  venta,
  moneda,
}: {
  porcentaje: number;
  venta?: number | null;
  moneda?: "USD" | "MXN";
}): React.JSX.Element {
  const sinVenta = venta !== undefined && venta !== null && !(venta > 0);
  if (sinVenta) {
    return (
      <Hint label={moneda ? `${moneda}: sin venta capturada` : "Sin venta capturada"}>
        <MargenBadge pct={null} venta={0} umbrales={UMBRAL_MARGEN_COTIZACION} />
      </Hint>
    );
  }
  const badge = <MargenBadge pct={porcentaje} venta={venta ?? undefined} umbrales={UMBRAL_MARGEN_COTIZACION} />;
  return moneda ? (
    <span className="inline-flex items-center gap-1.5">
      <Badge variant="outline" size="xs">{moneda}</Badge>
      {badge}
    </span>
  ) : badge;
}

/** Badge global de rentabilidad basado en porcentajes USD y MXN (sin mezclar monedas). */
export function RentabilidadGlobalBadge({
  porcentajeUSD,
  porcentajeMXN,
  tieneUSD,
  tieneMXN,
}: {
  porcentajeUSD: number;
  porcentajeMXN: number;
  tieneUSD: boolean;
  tieneMXN: boolean;
}): React.JSX.Element {
  const usdSaludable = !tieneUSD || porcentajeUSD > UMBRAL_SANO_USD;
  const mxnSaludable = !tieneMXN || porcentajeMXN > UMBRAL_SANO_MXN;
  const usdNegativo = tieneUSD && porcentajeUSD < 0;
  const mxnNegativo = tieneMXN && porcentajeMXN < 0;

  const badge = usdSaludable && mxnSaludable && (tieneUSD || tieneMXN)
    ? <Badge variant="success" className="text-body-sm font-semibold">Rentabilidad Saludable</Badge>
    : (usdNegativo || mxnNegativo)
      ? <Badge variant="destructive" className="text-body-sm font-semibold">Rentabilidad Negativa</Badge>
      : <Badge variant="warning" className="text-body-sm font-semibold">Rentabilidad Baja</Badge>;

  const partes: string[] = [];
  if (tieneUSD) partes.push(`USD ${formatPercent(porcentajeUSD)}`);
  if (tieneMXN) partes.push(`MXN ${formatPercent(porcentajeMXN)}`);
  if (partes.length === 0) return badge;

  return <Hint label={`Detalle por moneda: ${partes.join(" · ")}`}>{badge}</Hint>;
}
