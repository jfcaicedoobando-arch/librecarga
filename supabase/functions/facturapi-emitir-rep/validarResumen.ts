import type { ResumenRemoto } from "./resumenProveedor.ts";
import { claveImpuesto, type ImpuestoRep } from "./paridadResumen.ts";

function registro(valor: unknown): valor is Record<string, unknown> {
  return valor !== null && typeof valor === "object" && !Array.isArray(valor);
}

/** Un cuerpo malformado no acredita paridad. Los impuestos omitidos siguen siendo opcionales. */
export function esResumenPago(r: unknown): r is ResumenRemoto {
  if (!registro(r) || !Number.isInteger(r.installment) || Number(r.installment) < 1
    || !Number.isFinite(r.last_balance) || !Number.isFinite(r.amount)
    || (r.total != null && !Number.isFinite(r.total))
    || (r.currency != null && (typeof r.currency !== "string" || !r.currency.trim()))
    || (r.uuid != null && typeof r.uuid !== "string")) return false;
  return impuestosValidos(r.taxes);
}

function impuestoValido(t: unknown): t is ImpuestoRep {
  if (!registro(t) || (t.type !== "IVA" && t.type !== "ISR") || !Number.isFinite(t.base)
    || (t.withholding !== undefined && typeof t.withholding !== "boolean")) return false;
  if (t.factor === "Exento") {
    return t.type === "IVA" && !t.withholding && (t.rate == null || t.rate === 0);
  }
  return (t.factor === undefined || t.factor === "Tasa") && Number.isFinite(t.rate);
}

function impuestosValidos(taxes: unknown): boolean {
  if (taxes == null) return true;
  if (!Array.isArray(taxes)) return false;
  const grupos = new Set<string>();
  for (const t of taxes) {
    if (!impuestoValido(t)) return false;
    const clave = claveImpuesto(t);
    if (grupos.has(clave)) return false;
    grupos.add(clave);
  }
  return true;
}
