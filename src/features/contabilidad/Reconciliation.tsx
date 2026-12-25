import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { DetailTable, DetailTableHead, DetailTableRow } from "@/components/shared/DetailTable";
import { FormField } from "@/components/shared/FormField";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { hoyMx } from "@/lib/date/mx";
import { formatDate } from "@/lib/formatters";
import { bridge, type Comparison, difference, metricKeys, metrics, money } from "./bridge";
import { bridgeKeys } from "./queryKeys";
import { Journal, type Metric } from "./ReconciliationJournal";

export function Reconciliation({ org }: { org: string }) {
  const cache = useQueryClient();
  const [period, setPeriod] = useState(() => hoyMx());
  const [metric, setMetric] = useState<Metric>("exceptions");
  const result = useQuery({
    queryKey: bridgeKeys.comparison(org, period),
    enabled: Boolean(period),
    retry: false,
    queryFn: () => bridge<Comparison>(org, "reconciliation", { period }),
  });

  return (
    <section className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-4">
          <FormField label="Saldo al cierre del día" htmlFor="librepaq-period" className="w-full max-w-xs">
            <DatePickerMx
              id="librepaq-period"
              aria-label="Saldo al cierre del día"
              allowClear={false}
              value={period}
              max={hoyMx()}
              onChange={setPeriod}
              className="w-full"
            />
          </FormField>
          <Button
            disabled={result.isFetching || !period}
            loading={result.isFetching}
            variant="outline"
            onClick={() => void cache.invalidateQueries({ queryKey: bridgeKeys.comparison(org, period) })}
          >
            {!result.isFetching && <RefreshCw className="mr-2 size-4" aria-hidden />}
            Actualizar saldos
          </Button>
          <Button variant="outline" onClick={() => setMetric("exceptions")}>
            Revisar pendientes de cierre
          </Button>
        </CardContent>
      </Card>

      {result.error && (
        <ErrorStateInline
          title="No se pudo consultar la conciliación"
          message={result.error.message}
          onRetry={() => void result.refetch()}
          retrying={result.isFetching}
        />
      )}

      {!!result.data?.originPending && (
        <Alert className="border-warning/60">
          <AlertTriangle className="size-4 text-warning" aria-hidden />
          <AlertTitle>Envíos sin acuse en LibreCarga ({result.data.originPending})</AlertTitle>
          <AlertDescription role="status" className="space-y-2">
            <p>
              Revisa la cola antes del cierre, incluso si los saldos coinciden. Un envío en tránsito puede estar en revisión en LibrePaq.
            </p>
            <Button variant="outline" size="sm" onClick={() => setMetric("origin")}>
              Ver envíos sin acuse
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {result.data && (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <DetailTable
                className="text-right text-body-sm tabular-nums sm:[&_td]:px-3 max-sm:block max-sm:[&_thead]:sr-only max-sm:[&_tbody]:block"
                caption={`Conciliación de saldos en pesos al ${formatDate(period)}`}
                header={
                  <>
                    <DetailTableHead scope="col">Concepto</DetailTableHead>
                    <DetailTableHead scope="col" className="text-right">LibreCarga</DetailTableHead>
                    <DetailTableHead scope="col" className="text-right">LibrePaq</DetailTableHead>
                    <DetailTableHead scope="col" className="text-right">Diferencia</DetailTableHead>
                  </>
                }
              >
                {metricKeys.map((key) => {
                  const left = result.data.expected[key];
                  const right = result.data.actual[key];
                  const delta = difference(left, right);
                  return (
                    <DetailTableRow key={key} className="max-sm:grid max-sm:grid-cols-2 max-sm:items-center max-sm:gap-2 max-sm:px-4 max-sm:py-3 max-sm:[&_td]:break-words">
                      <th scope="row" className="text-left sm:p-3">
                        <button
                          type="button"
                          className="text-primary hover:underline font-medium"
                          aria-pressed={metric === key}
                          onClick={() => setMetric(key)}
                        >
                          {metrics[key]}
                        </button>
                      </th>
                      <td className="max-sm:text-left">
                        <span className="block text-label text-muted-foreground sm:hidden" aria-hidden>LibreCarga</span>
                        {money(left)}
                      </td>
                      <td>
                        <span className="block text-label text-muted-foreground sm:hidden" aria-hidden>LibrePaq</span>
                        {money(right)}
                      </td>
                      <td className="max-sm:col-start-2 max-sm:row-start-1">
                        <span className="block text-label text-muted-foreground sm:hidden" aria-hidden>Diferencia</span>
                        <span className={delta != null && delta !== 0 ? "text-destructive font-semibold" : ""}>{money(delta)}</span>
                      </td>
                    </DetailTableRow>
                  );
                })}
              </DetailTable>
            </div>
          </CardContent>
        </Card>
      )}

      <p className="text-body-sm text-muted-foreground">
        Diferencia en pesos entre LibreCarga y LibrePaq. La cartera y los bancos son acumulados. N/D indica que
        falta información para calcular el saldo.
      </p>

      {result.data && <Journal key={period + metric} org={org} metric={metric} period={period} />}
    </section>
  );
}
