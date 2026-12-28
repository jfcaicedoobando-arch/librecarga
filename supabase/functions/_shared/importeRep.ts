import { CLAVES_FORMA_PAGO_SAT } from "./formaMetodoPago.ts";

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

const FORMA_PAGO_MAP: Record<string, string> = {
  transferencia: "03",
  transfer: "03",
  cheque: "02",
  efectivo: "01",
  tarjeta: "04",
  "tarjeta de crédito": "04",
  "tarjeta de credito": "04",
  "tarjeta de débito": "28",
  "tarjeta de debito": "28",
};

export const MSG_REP_FORMA_PAGO_INVALIDA =
  "La forma de pago del cobro no es válida para el complemento de pago: el SAT exige una clave " +
  "real del catálogo c_FormaPago (efectivo, transferencia, cheque, tarjeta…) distinta de 99 " +
  "(Por definir). Corrige la forma de pago del cobro registrado y vuelve a intentar el timbrado.";

/**
 * P1 · Auditoría fiscal — FormaDePagoP del REP: el pago YA se recibió, así que
 * nunca se inventa un 99. Devuelve `null` cuando el dato está ausente, fuera
 * del catálogo o es 99/"Otro": el timbrado se detiene ANTES del PAC y el pago
 * queda registrado con su estado de error reintentable.
 */
export function normalizarFormaPago(formaPago: string | null | undefined): string | null {
  if (!formaPago) return null;
  const v = formaPago.trim();
  if (v === "") return null;
  if (/^\d{2}$/.test(v)) {
    if (v === "99") return null;
    return CLAVES_FORMA_PAGO_SAT.includes(v) ? v : null;
  }
  const key = v.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return FORMA_PAGO_MAP[key] ?? null;
}

/**
 * FormaDePagoP obligatoria para armar el payload. `validateRepContext` ya
 * bloquea el caso inválido antes del claim; esto es la red de seguridad para
 * que ningún camino envíe 99 o una clave fuera de catálogo al PAC.
 */
export function formaPagoRepObligatoria(formaPago: string | null | undefined): string {
  const codigo = normalizarFormaPago(formaPago);
  if (codigo === null) throw new Error(MSG_REP_FORMA_PAGO_INVALIDA);
  return codigo;
}

/**
 * AUD92: EquivalenciaDR = unidades de la factura por unidad recibida.
 * Facturapi PaymentInput no admite Monto directo: lo deriva de amount/exchange.
 * Usamos los importes que realmente se serializan (2 decimales para MXN/USD/EUR),
 * no el TC histórico de emisión. La verificación impide alterar Monto por redondeo.
 * Referencia: docs.facturapi.io/redocusaurus/api-es.yaml, PaymentInput (2026-10-05).
 */
export function equivalenciaDelCobro(ctx: { monto: number; moneda: string; documento_relacionado: { moneda_dr: string; imp_pagado: number } }): number | null {
  const recibido = round2(ctx.monto);
  const aplicado = round2(ctx.documento_relacionado.imp_pagado);
  if (!Number.isFinite(recibido) || !Number.isFinite(aplicado) || recibido <= 0 || aplicado <= 0) return null;
  if (ctx.moneda === ctx.documento_relacionado.moneda_dr) return recibido === aplicado ? 1 : null;
  const factor = Math.round((aplicado / recibido) * 1e10) / 1e10;
  return factor > 0 && round2(aplicado / factor) === recibido ? factor : null;
}
