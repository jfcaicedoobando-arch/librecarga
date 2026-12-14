import type { ResumenRemoto } from "./resumenProveedor.ts";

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

function impuestosValidos(taxes: unknown): boolean {
  if (taxes == null) return true;
  if (!Array.isArray(taxes)) return false;
  const grupos = new Set<string>();
  for (const t of taxes) {
    if (!registro(t) || (t.type !== "IVA" && t.type !== "ISR")
      || !Number.isFinite(t.base) || !Number.isFinite(t.rate)
      || (t.withholding !== undefined && typeof t.withholding !== "boolean")) return false;
    const clave = [t.type, t.rate, t.withholding === true].join("|");
    if (grupos.has(clave)) return false;
    grupos.add(clave);
  }
  return true;
}
