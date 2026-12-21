import { difference, metricKeys, type Comparison } from "./bridge";

export type MetricKey = typeof metricKeys[number];
export function compareMetric(data: Comparison, key: MetricKey) {
  const mapped = !data.closing?.coverage.unmapped.includes(key);
  const right = mapped ? data.actual[key] : null;
  const delta = difference(data.expected[key], right);
  const label = !mapped ? "Falta equivalencia" : delta === null ? "Faltan datos" : delta ? "Diferencia" : "Coincide";
  return { right, delta, label };
}

export function closingStatus(data: Comparison, period: string) {
  const c = data.closing;
  if (!c) return { title: "Cobertura sin verificar", pending: true };
  const end = new Date(period + "T00:00:00Z");
  end.setUTCDate(end.getUTCDate() + 1);
  const fullMonth = end.getUTCDate() === 1 && c.cutoff <= period.slice(0, 7) + "-01";
  const checks = metricKeys.map(k => compareMetric(data, k).delta);
  const missing = !c.sources || c.covered !== c.sources || c.incomplete > 0 || !!data.originPending;
  const open = c.coverage.blocked + c.coverage.rejected + c.coverage.pending;
  const pending = missing || open !== 0 || checks.some(delta => delta !== 0);
  const scope = fullMonth ? "Fin de mes" : "Corte parcial";
  const title = !c.sources ? "Sin evidencia de origen" : pending ? "Revisión pendiente" : "Saldos conciliados";
  return { title: scope + " · " + title, pending };
}
