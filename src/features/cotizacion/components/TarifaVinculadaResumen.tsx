import { Link2, Unlink, RefreshCcw, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/formatters/numbers";
import { formatRecargosResumen } from "@/lib/formatters/tarifaRecargos";
import { CartaGarantiaBadge, destinoDe, etiquetaRutaCompleta, origenDe } from "@/features/costeo";
import type { useTarifaVinculada } from "@/features/cotizacion/hooks/useTarifaVinculada";

interface Props {
  tarifa: NonNullable<ReturnType<typeof useTarifaVinculada>["data"]>;
  vencidaAntesDeValidez: boolean;
  tipoMismatch: boolean;
  sinCatalogoParaValidar: boolean;
  onCambiar: () => void;
  onQuitar: () => void;
}

/**
 * Resumen de la tarifa marítima vinculada y sus alertas de vigencia/contenedor.
 * Extraído de `TarifaVinculadaPanel.tsx` (Power of 10 ≤200 líneas y complexity).
 */
export function TarifaVinculadaResumen({
  tarifa,
  vencidaAntesDeValidez,
  tipoMismatch,
  sinCatalogoParaValidar,
  onCambiar,
  onQuitar,
}: Props) {
  const moneda = tarifa.moneda ?? "USD";
  const recargos = formatRecargosResumen(tarifa);
  return (
    <div className="rounded-md border bg-muted/30 p-3 space-y-2">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Link2 className="size-4 text-primary" />
            <span className="font-medium">{tarifa.naviera_nombre}</span>
            <span className="text-muted-foreground">·</span>
            <span className="text-body">{etiquetaRutaCompleta(origenDe(tarifa), destinoDe(tarifa))}</span>
            <Badge variant="secondary">{tarifa.tipo_contenedor_nombre}</Badge>
            {recargos.fxIncompleto && (
              <Badge variant="outline" className="bg-warning/15 text-warning border-warning/30 text-label">
                TC pendiente
              </Badge>
            )}
          </div>
          <p className="text-body-sm text-muted-foreground">
            Agente: {tarifa.agente_nombre} · Vigente hasta {tarifa.vigente_hasta} ·
            {" "}{formatCurrency(Number(tarifa.flete_base), moneda)} +
            {" "}{recargos.texto} recargos
          </p>
          <div className="pt-1"><CartaGarantiaBadge tarifa={tarifa} /></div>
        </div>
        <div className="flex gap-2 shrink-0">
          <Button type="button" size="sm" variant="outline" onClick={onCambiar}>
            <RefreshCcw className="size-4 mr-1" /> Cambiar
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onQuitar}>
            <Unlink className="size-4 mr-1" /> Quitar
          </Button>
        </div>
      </div>

      {vencidaAntesDeValidez && (
        <div className="flex items-start gap-2 text-body-sm text-warning">
          <AlertTriangle className="size-3.5 mt-0.5" />
          La tarifa vence el {tarifa.vigente_hasta}, antes de la validez ofrecida al cliente.
        </div>
      )}
      {tipoMismatch && (
        <div className="flex items-start gap-2 text-body-sm text-warning">
          <AlertTriangle className="size-3.5 mt-0.5" />
          El tipo de contenedor del Paso 1 difiere del de la tarifa. Considera cambiar la tarifa.
        </div>
      )}
      {sinCatalogoParaValidar && (
        <p className="text-body-sm text-warning">
          No se pudo comprobar el tipo de contenedor: el catálogo no está disponible.
        </p>
      )}
    </div>
  );
}
