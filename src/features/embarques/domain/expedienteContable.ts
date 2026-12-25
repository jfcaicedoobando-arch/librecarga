import type { Detail } from "@/features/contabilidad";
import { esUuid } from "@/lib/esUuid";

export type MovimientoExpediente = Detail & {
  id?: string;
  source: string;
  kind: string;
  version?: number;
};
export interface ExpedienteRespuesta {
  linked: boolean;
  events: MovimientoExpediente[];
}

function centavos(n: number | undefined) {
  if (n == null || !Number.isFinite(n)) return NaN;
  const c = Math.round(n * 100);
  return Number.isSafeInteger(c) && c / 100 === n ? c : NaN;
}

export const esProvision = (m: MovimientoExpediente) =>
  m.kind === "accrual_income" || m.kind === "accrual_cost";

function paridadValida(m: MovimientoExpediente) {
  return m.currency === "MXN" ? m.rate === 1
    : ["USD", "EUR"].includes(m.currency) && Number.isFinite(m.rate) && Number(m.rate) > 1;
}

function repartoExacto(m: MovimientoExpediente, embarqueId: string, importe: number) {
  const part = m.allocations?.[0];
  return m.allocations?.length === 1 && part?.shipmentId === embarqueId &&
    centavos(part.amount) === importe && (m.shipmentAmount == null || centavos(m.shipmentAmount) === importe);
}

function comprobarProvision(m: MovimientoExpediente, embarqueId: string) {
  if (!esProvision(m) || m.state !== "active") return;
  const importe = centavos(m.amount);
  const cubierto = centavos(m.coveredAmount);
  if (!esUuid(m.source) || m.source !== m.support) return "Verifica el concepto de origen.";
  if (!(importe > 0 && cubierto >= 0) || centavos(m.originalAmount) !== importe + cubierto ||
      (cubierto > 0 && !m.coveredOn)) return "Revisa el importe original y la cobertura por factura.";
  if (!repartoExacto(m, embarqueId, importe)) return "Verifica la distribución entre embarques.";
  if (!paridadValida(m)) return "Verifica la paridad de la provisión.";
}

function incidencia(m: MovimientoExpediente, embarqueId: string) {
  if (m.state === "excluded" || m.state === "cancelled") return;
  if (m.issue) return m.issue;
  if (!m.date) return "Confirma la fecha de origen.";
  if (m.state === "pending") return "Completa el soporte en LibreCarga.";
  if (m.state !== "active") return "Confirma el estado de origen.";
  return comprobarProvision(m, embarqueId);
}

function estadoOrigen(m: MovimientoExpediente, motivo?: string) {
  if (m.state === "cancelled") {
    if (m.status === "approved" && m.polizaId) return "Reversión registrada";
    return m.status === "pending" ? "Reversión por aprobar" : "Baja en origen";
  }
  if (m.state === "excluded") return m.kind === "commission" && m.amount === 0 ? "Sin comisión" : "Excluido";
  if (motivo) return "Revisar origen";
  if (esProvision(m)) return m.coveredAmount ? "Facturación parcial" : "Sin facturar";
  if (m.kind === "commission") return "Comisión devengada";
  if (m.kind === "commission_payment") return "Liquidación pagada";
  return "Vigente";
}

export function expedienteContable(events: MovimientoExpediente[], embarqueId: string) {
  const latest = new Map<string, MovimientoExpediente>();
  for (const m of events) {
    const key = m.kind + ":" + m.source;
    if ((latest.get(key)?.version ?? -1) < (m.version ?? 0)) latest.set(key, m);
  }
  const totals = new Map<string, { currency: string; income: number; cost: number }>();
  const rows = [...latest.values()].map((m) => {
    const issue = incidencia(m, embarqueId);
    const review = !!issue || ["blocked", "failed", "rejected"].includes(m.status ?? "");
    if (esProvision(m) && m.state === "active" && !issue) {
      const total = totals.get(m.currency) ?? { currency: m.currency, income: 0, cost: 0 };
      if (m.kind === "accrual_income") total.income += centavos(m.amount);
      else total.cost += centavos(m.amount);
      totals.set(m.currency, total);
    }
    return { m, issue, review, state: estadoOrigen(m, issue) };
  });
  return {
    rows: rows.sort((a, b) => Number(b.review) - Number(a.review) || (b.m.date ?? "").localeCompare(a.m.date ?? "")),
    reviewCount: rows.filter((r) => r.review).length,
    totals: [...totals.values()].map((t) => ({ ...t, income: t.income / 100, cost: t.cost / 100 })),
  };
}
