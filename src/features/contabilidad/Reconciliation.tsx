import { bridgeKeys } from "./queryKeys";
import { useBridgeField, usePilotBankStart } from "./useBridgeView";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { DetailTable, DetailTableHead, DetailTableRow } from "@/components/shared/DetailTable";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { todayLocalISO } from "@/lib/date/today";
import { bridge, type Comparison, metricKeys, metrics, money } from "./bridge";
import { compareMetric } from "./closing";
import { ClosingSummary } from "./ClosingSummary";
import { ClosingSource } from "./ClosingSource";
import { Journal, type Metric } from "./Journal";

export function Reconciliation({ org, cutoff }: { org: string; cutoff?: string }) {
  const cache = useQueryClient();
  const [period, setPeriod] = useBridgeField("period-" + cutoff, todayLocalISO());
  const [metric, setMetric] = useBridgeField<Metric | "missing">("metric-" + cutoff, "exceptions");
  const valid = !!period && period <= todayLocalISO() && (!cutoff || period >= cutoff);
  const result = useQuery({
    queryKey: bridgeKeys.comparison(org, period),
    enabled: valid,
    retry: false,
    queryFn: () => bridge<Comparison>(org, "reconciliation", { period, monthly: true }),
  });
  return (
    <section className="space-y-4">
      <div className="max-w-xs space-y-1">
        <label htmlFor="librepaq-saldo-cierre" className="block text-body-sm font-medium">
          Saldo al cierre del día
        </label>
        <DatePickerMx
          id="librepaq-saldo-cierre"
          aria-label="Saldo al cierre del día"
          value={period}
          calendarMin={cutoff}
          calendarMax={todayLocalISO()}
          allowClear={false}
          onChange={(v) => { setPeriod(v); setMetric("exceptions"); }}
        />
      </div>
      <Button
        disabled={result.isFetching || !valid}
        variant="outline"
        onClick={() => void cache.invalidateQueries({ queryKey: bridgeKeys.comparison(org, period) })}
      >
        Actualizar saldos
      </Button>
      {!valid && <p role="alert">Selecciona una fecha entre el inicio de la integración y hoy.</p>}
      {result.error && <p role="alert">{result.error.message}</p>}
      {result.isLoading && <p role="status">Calculando saldos y cobertura…</p>}
      {valid && !result.error && result.data && <ComparisonPanel key={period} org={org} period={period}
        data={result.data} metric={metric} setMetric={setMetric} />}
    </section>
  );
}

function ComparisonPanel({ org, period, data, metric, setMetric }: {
  org: string; period: string; data: Comparison; metric: Metric | "missing"; setMetric: (next: Metric | "missing") => void;
}) {
  const showSource = !!data.closing && metric !== "exceptions" && metric !== "origin";
  const pilotStart = usePilotBankStart();
  return (
    <>
      <ClosingSummary org={org} period={period} data={data}
        onMissing={() => setMetric("missing")} onPending={() => setMetric("exceptions")} />
      {!!data.originPending && (
        <div role="status" className="space-y-2 rounded-md border border-warning/60 p-3 text-body-sm">
          <p className="font-semibold">Envíos sin acuse en LibreCarga ({data.originPending})</p>
          <p>Revisa la cola antes del cierre, incluso si los saldos coinciden. Un envío en tránsito puede estar en revisión en LibrePaq.</p>
          <Button variant="outline" onClick={() => setMetric("origin")}>Ver envíos sin acuse</Button>
        </div>
      )}
        <DetailTable
          className="text-right text-body-sm tabular-nums sm:[&_td]:px-3 max-sm:block max-sm:[&_thead]:sr-only max-sm:[&_tbody]:block"
          caption={`Conciliación de saldos en pesos al ${period}`}
          header={
            <>
              <DetailTableHead scope="col">Concepto</DetailTableHead>
              <DetailTableHead scope="col" className="text-right">LibreCarga</DetailTableHead>
              <DetailTableHead scope="col" className="text-right">LibrePaq</DetailTableHead>
              <DetailTableHead scope="col" className="text-right">Diferencia</DetailTableHead>
              <DetailTableHead scope="col" className="text-right">Estado</DetailTableHead>
            </>
          }
        >
          {metricKeys.map((key) => {
            const { right, delta, label: state } = compareMetric(data, key);
            return (
              <DetailTableRow key={key} className="max-sm:grid max-sm:grid-cols-2 max-sm:items-center max-sm:gap-2 max-sm:py-3 max-sm:[&_td]:break-words">
                <th scope="row" className="text-left sm:p-3">
                  <button
                    type="button"
                    className="text-primary underline"
                    aria-pressed={metric === key}
                    onClick={() => setMetric(key)}
                  >
                    {metrics[key]}
                  </button>
                </th>
                <td className="max-sm:text-left">
                  <span className="block text-label text-muted-foreground sm:hidden" aria-hidden>LibreCarga</span>
                  {money(data.expected[key])}
                </td>
                <td>
                  <span className="block text-label text-muted-foreground sm:hidden" aria-hidden>LibrePaq</span>
                  {money(right)}
                </td>
                <td className="max-sm:col-start-2 max-sm:row-start-1">
                  <span className="block text-label text-muted-foreground sm:hidden" aria-hidden>Diferencia</span>
                  <span className={delta != null && delta !== 0 ? "text-destructive font-semibold" : ""}>{money(delta)}</span>
                </td>
                <td className="max-sm:col-span-2">{state}</td>
              </DetailTableRow>
            );
          })}
        </DetailTable>
      <p className="text-body-sm text-muted-foreground">
        Diferencia en pesos de LibreCarga menos LibrePaq. La cartera y los bancos son acumulados.
        N/D indica que falta información. Selecciona un concepto para investigar sus movimientos.
      </p>
      {pilotStart && <p className="text-body-sm">
        Bancos muestra el saldo al cierre del día elegido. Las bajas posteriores pueden explicar
        diferencias con el auxiliar vigente de Tesorería. Revisa cada cuenta en «Bancos».
      </p>}
      <Button variant="outline" onClick={() => setMetric("exceptions")}>Revisar pendientes de cierre</Button>
      <div className={showSource && metric !== "missing" ? "grid items-start gap-3 xl:grid-cols-2" : "grid gap-3"}>
        {showSource && <ClosingSource key={metric} org={org} metric={metric} period={period} />}
        {metric !== "missing" && <Journal key={period + metric} org={org} metric={metric} period={period} />}
      </div>
    </>
  );
}
