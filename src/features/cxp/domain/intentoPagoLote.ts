import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { conBloqueoPago } from "@/lib/financial/bloqueoPago";
import { newRequestId } from "@/lib/idempotency";
import {
  borrarMarcadorIntento, claveMarcadorIntento, guardarMarcadorIntento, leerMarcadorIntento,
} from "@/lib/financial/marcadorIntento";
import { normalizarLoteProveedor } from "./normalizarLoteProveedor";
import type { RegistrarPagoLoteInput } from "../services/pagoProveedorLote";

function rechazoConfirmado(error: unknown, recuperando: boolean) {
  if (!error || typeof error !== "object" || !("code" in error)) return false;
  const mensaje = "message" in error ? String(error.message) : "";
  if (/LC_LOTE_EN_PROCESO/.test(mensaje)) return false;
  // Un rechazo previo a la consulta de idempotencia no resuelve un envío anterior.
  if (recuperando) return /^LC_LOTE_(FECHA_FUTURA|TC_REQUERIDO|CUENTA_INACTIVA|IMPORTE_NO_CUADRA):/.test(mensaje);
  return /^(P0001|42501|(?:22|23)[A-Z0-9]{3})$/.test(String(error.code));
}

/** Sólo se conserva una huella opaca para recuperar el mismo reparto tras reabrir. */
export async function conIntentoPagoLote(
  input: RegistrarPagoLoteInput,
  enviar: (datos: RegistrarPagoLoteInput) => Promise<string>,
) {
  const scope = captureAuthDataScope();
  if (!scope.userId || !scope.organizationId) throw new Error("Confirma tu sesión y la empresa activa.");
  const ambito = JSON.stringify(["pago-lote-proveedor", scope.userId, scope.organizationId, input.proveedor_id]);
  const { request_id, renglones, ...datos } = normalizarLoteProveedor(input);
  const reparto = renglones.sort((a, b) => a.factura_id.localeCompare(b.factura_id));
  const { marcador, llave, recuperando } = await conBloqueoPago(ambito, async () => {
    const clave = await claveMarcadorIntento(ambito, {
      ...datos, referencia: datos.referencia.trim(), notas: datos.notas ?? "", renglones: reparto,
    });
    scope.assertCurrent();
    const anterior = leerMarcadorIntento(clave);
    const id = anterior ?? request_id ?? newRequestId();
    guardarMarcadorIntento(clave, id);
    return { marcador: clave, llave: id, recuperando: anterior !== null };
  });
  scope.assertCurrent();
  const limpiar = () => conBloqueoPago(ambito, () => borrarMarcadorIntento(marcador, llave));
  try {
    const lote = await enviar({ ...input, request_id: llave });
    if (!lote) throw new Error("El registro no confirmó el lote. Revisa el historial antes de reintentar.");
    await limpiar();
    return lote;
  } catch (error) {
    if (rechazoConfirmado(error, recuperando)) await limpiar();
    throw error;
  }
}
