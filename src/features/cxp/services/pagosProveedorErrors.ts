/**
 * Traductor de errores específicos al registrar pagos a proveedor.
 *
 * Mapea PostgrestError (Supabase) y otros errores conocidos a mensajes en
 * español-MX listos para `notifyError`. Evita que mensajes en inglés
 * (RLS, FK, trigger violations) lleguen al usuario final.
 */

import { LC_CODE_MESSAGES_TESORERIA } from "@/lib/errors/lcCodeMessages.tesoreria";

export interface ErrorLike {
  code?: string;
  message?: string;
  details?: string | null;
  hint?: string | null;
}

const FALLBACK = "No se pudo registrar el pago. Inténtalo de nuevo.";

type Regla = (e: ErrorLike) => string | null;

const REGLAS: Regla[] = [
  (e) => {
    const code = e.message?.split(":", 1)[0] || e.code;
    return code === "LC_ANTICIPO_DEVOLUCION_REGISTRADA" || code === "LC_PAGO_INTENTO_DISTINTO"
      ? LC_CODE_MESSAGES_TESORERIA[code] : null;
  },
  (e) => e.message?.includes("LC_PAGO_ANTICIPO_NO_EDITABLE")
    ? "Revierte la aplicación y vuelve a aplicar el anticipo. Su cargo original se conserva." : null,
  (e) => e.message && /LC_ANTICIPO_(APLICACION|MOVIMIENTO)_INCONSISTENTE/.test(e.message)
    ? "Revisa la aplicación y el movimiento original del anticipo antes de continuar." : null,
  (e) =>
    e.message && e.message.includes("LC_LOTE_FECHA_FUTURA")
      ? "La fecha del pago no puede ser futura."
      : null,
  (e) =>
    e.message && e.message.includes("LC_LOTE_FECHA_PREVIA_EMISION")
      ? "La fecha del pago es anterior a la emisión de una de las facturas del lote."
      : null,
  (e) =>
    e.message &&
    (e.message.includes("LC_LOTE_IMPORTE_NO_CUADRA") || e.message.includes("LC_LOTE_IMPORTE_REQUERIDO"))
      ? "El reparto no cuadra con el importe de la transferencia: no se permite sobrante sin asignar."
      : null,
  (e) =>
    e.message && e.message.includes("LC_LOTE_FACTURA_DUPLICADA")
      ? "Una factura aparece repetida en el lote. Revisa la selección."
      : null,
  (e) =>
    e.message && e.message.includes("LC_LOTE_TC_REQUERIDO")
      ? "No hay tipo de cambio disponible para un pago en lote en moneda extranjera. Reintenta en unos segundos."
      : null,
  (e) =>
    e.message && e.message.includes("LC_PAGO_TC_REQUERIDO")
      ? "El pago está en una moneda distinta a la de la cuenta y no tiene tipo de cambio registrado. Edita el pago, captura el TC y vuelve a regenerar el movimiento."
      : null,
  // BL-15: el cruce con EUR no está soportado por convertir_monto_pago_a_factura;
  // mensaje propio en vez del 22023 crudo.
  (e) =>
    e.message && e.message.includes("LC_PAGO_CRUCE_NO_SOPORTADO")
      ? "Ese cruce de monedas no está soportado (los pagos con EUR sólo se pueden registrar en la misma moneda de la factura). Registra el pago en la moneda de la factura."
      : null,
  (e) =>
    e.code === "LC_PAGO_SIN_APROBACION" || (e.message && e.message.includes("LC_PAGO_SIN_APROBACION"))
      ? "La factura debe estar aprobada antes de registrar pagos."
      : null,
  (e) =>
    e.code === "ORG_MISMATCH" || e.message === "ORG_MISMATCH"
      ? "La factura pertenece a otra organización. Cambia a la organización correcta y vuelve a intentarlo."
      : null,

  (e) =>
    e.code === "42501"
      ? "No tienes permiso para registrar pagos a proveedor en esta organización. Verifica tu rol o la organización activa."
      : null,
  (e) =>
    e.code === "23503"
      ? "Falta información relacionada (factura, cuenta bancaria o proveedor). Recarga la página e inténtalo de nuevo."
      : null,
  (e) => (e.code === "23505" ? "Ya existe un pago duplicado con esta referencia." : null),
  (e) =>
    e.message && e.message.includes("LC_CUENTA_SALDO_INSUFICIENTE")
      ? "El saldo disponible en la cuenta bancaria no alcanza para cubrir el pago."
      : null,
  (e) =>
    e.message && (/SOBREPAGO_PROVEEDOR/i.test(e.message) || /excede el saldo pendiente/i.test(e.message))
      ? "El pago excede el saldo pendiente de la factura. Revisa los pagos previos y las notas de crédito aplicadas."
      : null,
  // v13.497.1: la regla de "embarque cerrado" debe evaluarse ANTES del 23514
  // genérico; el candado de cierre emite ERRCODE check_violation y el mensaje
  // genérico ("no cumplen una regla del sistema") resultaba ambiguo.
  (e) =>
    e.message && /embarque\s+cerrado/i.test(e.message)
      ? "El expediente del embarque está cerrado, por eso no se pudo actualizar su costo. Reabre el embarque y vuelve a registrar el pago."
      : null,
  (e) => {
    if (e.code !== "23514" && e.code !== "check_violation") return null;
    if (e.message?.includes("aprobada")) {
      return "La factura debe estar aprobada antes de registrar pagos.";
    }
    return e.message?.trim()
      ? `Los datos del pago no cumplen una regla del sistema: ${e.message}`
      : "Los datos del pago no cumplen una regla del sistema.";
  },
];


export function traducirErrorPagoProveedor(err: unknown): string {
  if (!err) return FALLBACK;
  const e = err as ErrorLike;

  for (const regla of REGLAS) {
    const msg = regla(e);
    if (msg) return msg;
  }

  return e.message?.trim() ? `No se pudo registrar el pago: ${e.message}` : FALLBACK;
}
