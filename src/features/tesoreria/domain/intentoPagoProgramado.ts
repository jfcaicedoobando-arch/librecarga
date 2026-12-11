import { conBloqueoPago } from "@/lib/financial/bloqueoPago";
import { z } from "zod";
import {
  borrarMarcadorIntento, claveMarcadorIntento, guardarMarcadorIntento, leerMarcadorIntento,
} from "@/lib/financial/marcadorIntento";
import { safeLocalStorage } from "@/lib/browserStorage";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { newRequestId } from "@/lib/idempotency";

const schema = z.object({
  requestId: z.string().uuid(),
  confirmadoAnterior: z.string().uuid().nullable(),
  moneda: z.string().min(1),
  form: z.object({
    cuentaBancariaId: z.string(), fecha: z.string(), monto: z.number(),
    metodoPago: z.string(), referencia: z.string(), tipoCambio: z.number().nullish(),
  }),
});
export type IntentoPagoProgramado = z.infer<typeof schema>;
export type FormPago = IntentoPagoProgramado["form"];

export function datosInicialesPagoProgramado(factura: { saldo: number; moneda: string; tipo_cambio_usd?: number | null }, fecha: string): FormPago {
  return {
    cuentaBancariaId: "", fecha, monto: factura.saldo, metodoPago: "Transferencia",
    referencia: "", tipoCambio: factura.moneda === "MXN" ? null : factura.tipo_cambio_usd ?? null,
  };
}

export function claveIntentoPago(facturaId: string) {
  const { userId, organizationId } = captureAuthDataScope();
  return userId && organizationId ? "lc:pago-programado:" + JSON.stringify([userId, organizationId, facturaId]) : null;
}

const registro = z.union([schema, z.object({ confirmado: z.string().uuid() })]);

export function leerIntentoPago(clave: string | null, moneda?: string) {
  const valor = clave && safeLocalStorage.getItem(clave);
  const intento = valor ? registro.parse(JSON.parse(valor)) : null;
  if (intento && "requestId" in intento && moneda && moneda !== intento.moneda) {
    throw new Error("La moneda de la factura cambió. Verifica el pago original antes de registrar otro.");
  }
  return intento;
}

export function iniciarIntentoPago(clave: string, form: FormPago, ultimoConfirmado: string | null, moneda: string, requestId = newRequestId()) {
  const scope = captureAuthDataScope();
  return conBloqueoPago(clave, async () => {
    scope.assertCurrent();
    const anterior = leerIntentoPago(clave, moneda);
    if (anterior && "requestId" in anterior) {
      const marcador = await claveMarcadorIntento(clave, { moneda: anterior.moneda, form: anterior.form });
      scope.assertCurrent();
      guardarMarcadorIntento(marcador, anterior.requestId);
      return anterior;
    }
    if ((anterior?.confirmado ?? null) !== ultimoConfirmado) {
      throw new Error("El pago se confirmó en otra pestaña. Revisa la factura y vuelve a abrirla para registrar un pago nuevo.");
    }
    const marcador = await claveMarcadorIntento(clave, { moneda, form });
    scope.assertCurrent();
    const llave = leerMarcadorIntento(marcador) ?? requestId;
    guardarMarcadorIntento(marcador, llave);
    const intento = { requestId: llave, moneda, confirmadoAnterior: ultimoConfirmado, form: { ...form } };
    safeLocalStorage.setItem(clave, JSON.stringify(intento));
    const guardado = leerIntentoPago(clave);
    if (!guardado || !("requestId" in guardado) || guardado.requestId !== intento.requestId) {
      throw new Error("No se pudo conservar el intento de pago.");
    }
    return intento;
  });
}

export function mismaCapturaPago(a: FormPago, b: FormPago) {
  return a.cuentaBancariaId === b.cuentaBancariaId && a.fecha === b.fecha && a.monto === b.monto
    && a.metodoPago === b.metodoPago && a.referencia === b.referencia && a.tipoCambio === b.tipoCambio;
}

export function terminarIntentoPago(clave: string, requestId: string, confirmado: boolean) {
  return conBloqueoPago(clave, async () => {
    const actual = leerIntentoPago(clave);
    if (!actual || !("requestId" in actual) || actual.requestId !== requestId) return;
    const marcador = await claveMarcadorIntento(clave, { moneda: actual.moneda, form: actual.form });
    borrarMarcadorIntento(marcador, requestId);
    const vigente = leerIntentoPago(clave);
    if (!vigente || !("requestId" in vigente) || vigente.requestId !== requestId) return;
    // Al salir se descarta la captura privada. El marcador opaco sólo vive si faltó acuse.
    const conservar = confirmado ? requestId : actual.confirmadoAnterior;
    if (conservar) safeLocalStorage.setItem(clave, JSON.stringify({ confirmado: conservar }));
    else safeLocalStorage.removeItem(clave);
  });
}

export function cambioMonedaFactura(error: unknown): boolean {
  return typeof error === "object" && error !== null && "message" in error
    && String(error.message).startsWith("LC_PAGO_MONEDA_CAMBIO");
}

export function rechazoDefinitivoPago(error: unknown, recuperando = false): boolean {
  if (typeof error !== "object" || !error || !("code" in error)) return false;
  const mensaje = "message" in error ? String(error.message) : "";
  if (/LC_PAGO_(PROGRAMADO_EN_PROCESO|INTENTO_DISTINTO)/.test(mensaje)) return false;
  // Sólo estos rechazos ocurren tras idempotency_claim. Un error anterior al
  // claim (por ejemplo, permisos) no determina el resultado del primer envío.
  if (recuperando) return /^LC_(CUENTA_(SALDO_INSUFICIENTE|NO_EXISTE|INACTIVA|ORG_MISMATCH)|PAGO_(EXCEDE_SALDO|SIN_PROGRAMACION|FECHA_INVALIDA|TC_REQUERIDO|MONEDA_CUENTA_MISMATCH)):/.test(mensaje)
    && ["P0001", "23514"].includes(String(error.code));
  const code = String(error.code);
  return code === "P0001" || code === "42501" || /^(22|23)[A-Z0-9]{3}$/.test(code);
}

export function esPagoProgramadoRevertido(error: unknown): boolean {
  return typeof error === "object" && error !== null && "message" in error
    && String(error.message).startsWith("LC_PAGO_INTENTO_REVERTIDO:");
}
