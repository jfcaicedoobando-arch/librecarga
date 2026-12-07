import type { ReactNode } from "react";
import { Card, CardContent, CardTitle } from "@/components/ui/card";
import { KpiCard } from "@/components/shared/KpiCard";
import { KpiStrip } from "@/components/shared/KpiStrip";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CalendarDays, TrendingUp, Ship, CheckCircle2 } from "lucide-react";
import { formatCurrencyCompact, formatCurrency } from "@/lib/formatters";
import { useIsMobile } from "@/hooks/shared/useIsMobile";
import { ProfitTooltipContent, CoberturaTooltipContent } from "./ArribosCardTooltips";

export interface ArribosEsteMes {
  total: number;
  yaLlegaron: number;
  enCamino: number;
  profitUSD: number;
  ventaMXN: number;
  costoMXN: number;
  profitMXN: number;
  ventaMxnFromUsd: number;
  costoMxnFromUsd: number;
  ventaMxnFromEur: number;
  costoMxnFromEur: number;
  ventaMxnNative: number;
  costoMxnNative: number;
  gastosOperativosMXN: number;
}

interface Props {
  arribosEsteMes: ArribosEsteMes;
  isLoading: boolean;
  hideFinancials?: boolean;
}

function getBarStyles(perdida: boolean, pctReal: number) {
  if (perdida || pctReal < 50) {
    return { bar: "[&>div]:bg-destructive", text: "text-destructive" };
  }
  if (pctReal < 100) {
    return { bar: "[&>div]:bg-warning", text: "text-warning" };
  }
  return { bar: "[&>div]:bg-success", text: "text-success" };
}

/**
 * En móvil usa Popover para abrir con un toque. Una ayuda con diálogo
 * identificado también se abre al activar el control en escritorio.
 */
function InfoHint({ trigger, content, widthClass, popoverLabel }: {
  trigger: ReactNode;
  content: ReactNode;
  widthClass: string;
  popoverLabel?: string;
}) {
  const isMobile = useIsMobile();
  const contentProps = {
    side: "bottom",
    sideOffset: 8,
    collisionPadding: 8,
    className: `${widthClass} p-3`,
  } as const;
  if (isMobile || popoverLabel) {
    return (
      <Popover>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <PopoverContent aria-label={popoverLabel} align="center" {...contentProps}>
          {content}
        </PopoverContent>
      </Popover>
    );
  }
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>{trigger}</TooltipTrigger>
        <TooltipContent {...contentProps}>
          {content}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export function ArribosCard({ arribosEsteMes, isLoading, hideFinancials = false }: Props) {
  const gastos = arribosEsteMes.gastosOperativosMXN;
  const profitPositivo = Math.max(arribosEsteMes.profitMXN, 0);
  const pctReal = gastos > 0 ? Math.round((profitPositivo / gastos) * 100) : 0;
  const pctBarra = Math.min(100, pctReal);
  const faltante = Math.max(gastos - profitPositivo, 0);
  const sinGastos = gastos <= 0;
  const cobertura = sinGastos ? "Sin base para calcular" : `${pctReal}%`;
  const perdida = arribosEsteMes.profitMXN < 0;
  const { bar: barColor, text: pctTextColor } = getBarStyles(perdida, pctReal);
  const profitPositivoFlag = arribosEsteMes.profitMXN >= 0;

  return (
    <Card>
      <CardContent density="compact">
        <div
          className={`grid grid-cols-1 ${hideFinancials ? "2xl:grid-cols-[auto_minmax(0,1fr)]" : "2xl:grid-cols-[auto_minmax(0,1fr)_auto]"} 2xl:items-center gap-4 min-w-0`}
        >
          <div className="flex items-center gap-2 shrink-0">
            <div className="p-2 rounded-lg bg-linear-to-br/srgb from-primary to-primary/80">
              <CalendarDays className="h-4 w-4 text-primary-foreground" />
            </div>
            <CardTitle as="h3">Arribos del mes según ETA</CardTitle>
          </div>

          <div className="flex-1 min-w-0">
            <KpiStrip
              desktopCols={hideFinancials ? 3 : 4}
              mobileStack
              mobileCols={1}
            >
              <KpiCard label="Total" value={arribosEsteMes.total} loading={isLoading} />
              <KpiCard
                label="Ya llegaron"
                value={arribosEsteMes.yaLlegaron}
                icon={CheckCircle2}
                variant="success"
                loading={isLoading}
              />
              <KpiCard
                label="Pendientes de arribo"
                value={arribosEsteMes.enCamino}
                icon={Ship}
                variant="warning"
                loading={isLoading}
              />
              {!hideFinancials && (
                <KpiCard
                  label="Utilidad MXN proyectada"
                  value={formatCurrencyCompact(arribosEsteMes.profitMXN, "MXN")}
                  valueTooltip={formatCurrency(arribosEsteMes.profitMXN, "MXN")}
                  icon={TrendingUp}
                  variant={profitPositivoFlag ? "success" : "destructive"}
                  loading={isLoading}
                >
                  {!isLoading && (
                    <InfoHint
                      widthClass="w-[min(320px,calc(100vw-2rem))]"
                      popoverLabel="Desglose de utilidad proyectada"
                      trigger={
                        <Button type="button" variant="link" size="sm" className="h-auto p-0 pt-0.5 text-label font-medium text-primary">
                          Ver desglose
                        </Button>
                      }
                      content={<ProfitTooltipContent data={arribosEsteMes} />}
                    />
                  )}
                </KpiCard>
              )}
            </KpiStrip>
          </div>

          {!hideFinancials && (
            <div className="flex flex-col gap-0.5 w-full 2xl:w-56 2xl:min-w-56 shrink-0">
              {isLoading ? <Skeleton className="h-5 w-full" /> : (
                <InfoHint
                  widthClass="w-[min(280px,calc(100vw-2rem))]"
                  popoverLabel="Cálculo de la cobertura de gastos fijos"
                  trigger={
                    <button
                      type="button"
                      aria-label={`Ver cálculo de cobertura de gastos fijos (${cobertura})`}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {!sinGastos && (
                        <Progress aria-hidden="true" value={pctBarra} className={`h-2 flex-1 ${barColor}`} />
                      )}
                      <span className={sinGastos ? "w-full text-center text-body-sm text-muted-foreground" : `w-12 text-right text-body-sm font-semibold tabular-nums ${pctTextColor}`}>
                        {cobertura}
                      </span>
                    </button>
                  }
                  content={
                    <CoberturaTooltipContent
                      profitMXN={arribosEsteMes.profitMXN}
                      gastos={gastos}
                      faltante={faltante}
                      sinGastos={sinGastos}
                      perdida={perdida}
                      pctReal={pctReal}
                    />
                  }
                />
              )}
              <p className="text-label text-muted-foreground text-center">Cobertura proyectada de gastos fijos</p>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
