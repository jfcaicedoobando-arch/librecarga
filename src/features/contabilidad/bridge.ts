import { formatCurrency } from "@/lib/formatters";
export { bridge, type BridgeAction } from "./services/bridge";

export const requiresConnection = (name: string) => ["Equivalencias", "Excepciones", "Conciliación"].includes(name);

export interface Operation {
  id: string;
  version?: number;
  origin_state?: string | null;
  origin_day?: string | null;
  cancelled_on?: string | null;
  kind: string;
  source: string;
  reference?: string;
  amount?: string;
  currency?: string;
  status: string;
  attempts: number;
  reason: string | null;
  poliza_id: string | null;
  created_at: string;
}
export interface Overview {
  canManage: boolean;
  batchOnly?: boolean;
  link: {
    company: string;
    rfc: string;
    cutoff: string;
    requested_cutoff?: string | null;
    conciliacion_2027?: boolean;
    history_month?: string | null;
    state: string;
    suspended?: boolean;
    remote_suspended?: boolean;
  } | null;
  events: Operation[];
  total: number;
  historyTotal: number;
  history: Array<{ action: string; event_id?: string; reason?: string; created_at: string; actor?: string }>;
}
export interface HistoryPreview {
  month: string;
  cutoff: string;
  total: number;
  ready: number;
  review: number;
  cancelled: number;
  openings: number;
  queued: number;
  unchanged: number;
  newEvents: number;
  deferred: number;
  kinds: Array<{ kind: string; total: number }>;
  issues: Array<{ issue: string; total: number }>;
}
export interface Catalog {
  accounts: Array<{ id: string; code: string; name: string }>;
  segments: Array<{ id: string; code: string; name: string }>;
  parties: Array<{ id: string; rfc: string; nombre: string }>;
  mappings: Array<{ key: string; account_id?: string; segment_id?: string }>;
}
export interface Detail {
  shipmentAmount?: number;
  foreign?: boolean;
  kind?: string;
  source?: string;
  support?: string;
  status?: string;
  polizaId?: string | null;
  originalAmount?: number;
  coveredAmount?: number;
  coveredOn?: string;
  commissions?: Array<{ source: string; amount: number }>;
  state?: string;
  cancelledOn?: string;
  reclassifiedOn?: string;
  paymentOn?: string;
  reference: string;
  date: string;
  amount: number;
  currency: string;
  rate: number | null;
  uuid?: string;
  relatedUuid?: string;
  openAmount?: number;
  bankId?: string;
  issue?: string;
  category?: string;
  method?: string;
  allocations?: Array<{ shipmentId: string; reference: string; mode: string; amount: number }>;
  applications?: Array<{ id: string; uuid?: string; applied: number; currency: string }>;
}
export const metricKeys = ["cxc", "cxp", "banks", "revenue", "costs"] as const;
export const metrics: Record<(typeof metricKeys)[number], string> = {
  cxc: "Cuentas por cobrar",
  cxp: "Cuentas por pagar",
  banks: "Bancos",
  revenue: "Ingresos facturados del mes",
  costs: "Costos facturados del mes",
};
type Balances = Record<keyof typeof metrics, number | null>;
export type Closing = {
  sources: number; covered: number; incomplete: number; asOf: string; cutoff: string;
  closed: boolean; yearClosed: boolean; sharedAt: string | null; stale: boolean; canShare: boolean;
  coverage: { pending: number; blocked: number; rejected: number; approved: number; linked: number; unmapped: string[] };
};
export type Comparison = { actual: Balances; expected: Balances; originPending?: number; closing?: Closing };
export function difference(left: number | null, right: number | null) {
  if (left == null || right == null) return null;
  return (Math.round(left * 100) - Math.round(right * 100)) / 100;
}
export function money(value: number | null, currency = "MXN") {
  if (value == null) return "N/D";
  return formatCurrency(value, currency);
}
// El puente conserva el acuse del evento incluso si cambia la contabilidad del ejercicio.
export function polizaDelAcuse(id: string, reversal = false) {
  return (reversal ? "Póliza de reversión del acuse" : "Póliza del acuse") + " · " + id;
}
const labels: Record<string, string> = {
  active: "Activa",
  paused: "Pausada",
  connecting: "Vinculación pendiente",
  revoked: "Revocada",
  queued: "En cola",
  retry: "Reintento pendiente",
  sending: "Enviando",
  failed: "Falló el envío",
  blocked: "Requiere revisión",
  pending: "Por aprobar",
  linked: "Cotejado",
  approved: "Aprobado",
  rejected: "Rechazado",
  superseded: "Sustituido",
  history_month: "Lote mensual preparado",
  history_all: "Históricos completos preparados",
  exception_assign: "Caso asignado",
  exception_take: "Caso tomado",
  exception_unassign: "Responsable retirado",
  exception_work: "Corrección iniciada",
  exception_verify: "Comprobación solicitada",
  exception_reopen: "Caso reabierto",
  sale: "Venta",
  purchase: "Compra",
  sale_credit: "NC cliente",
  purchase_credit: "NC proveedor",
  receipt: "Cobro",
  payment: "Pago",
  rep: "REP",
  advance: "Anticipo",
  advance_refund: "Devolución",
  advance_apply: "Aplicación",
  adjustment: "Ajuste",
  transfer: "Traspaso",
  commission: "Comisión",
  commission_payment: "Liquidación",
  insurance: "Seguro",
  accrual_cost: "Provisión de costo",
  accrual_income: "Provisión de ingreso",
};
export function label(key: string) {
  return labels[key] ?? key;
}

export function movementLabel(kind: string, source?: string, pilotStart?: string) {
  if (!pilotStart || !source?.startsWith("opening:")) return label(kind);
  return kind === "payment" ? "Apertura bancaria con saldo negativo" : "Apertura bancaria";
}

export function isLinked(link: Overview["link"]): link is NonNullable<Overview["link"]> {
  return !!link && ["paused", "active"].includes(link.state);
}
