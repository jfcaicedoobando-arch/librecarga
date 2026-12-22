import type { Detail } from "./bridge";

export type Entry = Detail & { id?: string; source: string; kind: string; version?: number };
export type Inspection = {linked: boolean; events: Entry[]; draftIssue?: string};

const areas = {
  sale: "Facturación", sale_credit: "Facturación", purchase: "Cuentas por pagar",
  purchase_credit: "Cuentas por pagar", receipt: "Tesorería", payment: "Tesorería",
  transfer: "Tesorería", advance: "Tesorería", commission: "Comisiones", commission_payment: "Comisiones",
  accrual_cost: "Operaciones", accrual_income: "Operaciones",
};

function owner(item: Detail) {
  if (item.kind === "rep") return item.source?.startsWith("supplier:") ? "Cuentas por pagar" : "Cobranza";
  return Object.entries(areas).find(([key]) => key === item.kind)?.[1] ?? "Contabilidad";
}

export function diagnosis(item: Detail) {
  const area = owner(item);
  if (item.status === "superseded") return "Consulta la versión más reciente del movimiento.";
  if (item.status === "approved" || item.status === "linked") {
    return item.polizaId ? null : "Contabilidad · Confirma la póliza asociada en LibrePaq.";
  }
  if (item.status === "retry" || item.status === "failed") return "Administración · Revisa el envío y su último acuse antes de reintentar.";
  if (item.state === "cancelled" && !item.cancelledOn) return area+" · Confirma la fecha de baja y el documento sustituido, si corresponde.";
  if (item.issue === "LC_CFDI_REQUIRES_NEW_VERSION") return area+" · Corrige el documento original para generar una nueva versión.";
  if (item.issue) return area+" · "+item.issue;
  if (item.status === "rejected") return area+" · Revisa el rechazo con el contador antes de corregir el origen.";
  if (item.status === "blocked") return "Contabilidad · Comprueba el motivo y las equivalencias en LibrePaq.";
  if (item.status === "pending") return "Contabilidad · Revisa la propuesta en LibrePaq.";
  return originAdvice(item, area);
}

function originAdvice(item: Detail, area: string) {
  if (item.state === "cancelled") return "Contabilidad · Verifica la baja y su efecto en la póliza anterior.";
  if (item.currency !== "MXN" && !(Number(item.rate)>0)) return area+" · Revisa el tipo de cambio de la fecha de la operación.";
  if (item.kind === "rep" && !item.uuid) return area+" · Vincula el complemento de pago sin repetir el movimiento bancario.";
  if (item.state === "pending") return area+" · Comprueba el soporte y las relaciones del movimiento.";
  if (!item.status) return "Sin envío registrado. Verifica la fecha de inicio de la integración y la vista previa del mes.";
  return null;
}
