import { z } from "zod";
import { getStorageRef, safeLocalStorage } from "@/lib/browserStorage";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { conBloqueoPago } from "@/lib/financial/bloqueoPago";
import {
  borrarMarcadorIntento, claveMarcadorIntento, guardarMarcadorIntento, leerMarcadorIntento,
} from "@/lib/financial/marcadorIntento";
import { newRequestId } from "@/lib/idempotency";
import { capturaCobro, destinoCobro, type CapturaCobro } from "./capturaCobro";

// Sólo una operación incierta conserva datos económicos. La confirmación deja
// únicamente su UUID para detectar capturas antiguas abiertas en otra pestaña.
const pendiente = z.object({ id: z.string().uuid(), datos: capturaCobro });
const registro = z.object({
  confirmado: z.string().uuid().nullable(),
  pendiente: pendiente.nullable(),
});
export type CobroPendiente = z.infer<typeof pendiente>;
export const CAMBIO_COBRO = "lc:cobro-cliente-cambio";
const PREFIJO = "lc:cobro-cliente:";
type Registro = z.infer<typeof registro>;
type Clase = "individual" | "lote";

export class ErrorIntentoCobro extends Error {}

function leer(clave: string): Registro {
  try {
    // Distinguir la ausencia de la llave de una lectura denegada.
    const valor = getStorageRef("local")?.getItem(clave);
    if (valor === undefined) throw new Error("Almacenamiento no disponible");
    if (valor === null) return { confirmado: null, pendiente: null };
    return registro.parse(JSON.parse(valor));
  } catch {
    throw new ErrorIntentoCobro("No se pudo verificar el último cobro. Revisa el historial de pagos antes de reintentar.");
  }
}

function guardar(clave: string, estado: Registro) {
  const valor = JSON.stringify(estado);
  safeLocalStorage.setItem(clave, valor);
  if (safeLocalStorage.getItem(clave) !== valor) {
    throw new ErrorIntentoCobro("No se pudo conservar el intento de cobro. Verifica el almacenamiento y el historial de pagos.");
  }
  window.dispatchEvent(new Event(CAMBIO_COBRO));
}

/** Se toma al abrir, antes de que otra pestaña pueda confirmar la misma captura. */
export function abrirIntentoCobro(clase: Clase, destino?: string): Apertura {
  const scope = captureAuthDataScope();
  if (!destino || !scope.userId || !scope.organizationId) return null;
  const clave = PREFIJO + JSON.stringify([scope.userId, scope.organizationId, clase, destino]);
  try {
    const { confirmado, pendiente: previo } = leer(clave);
    return { clave, clase, destino, scope, confirmado, pendiente: !!previo, recuperarId: null };
  } catch {
    return null;
  }
}

type Apertura = {
  clave: string; clase: Clase; destino: string; scope: ReturnType<typeof captureAuthDataScope>;
  confirmado: string | null; pendiente: boolean; recuperarId: string | null;
} | null;
type Solicitud<T> = {
  destino: string;
  contenido: CapturaCobro;
  propuesto?: string | null;
  enviar: (id: string) => Promise<T>;
};

export function leerCobrosPendientes() {
  const { userId, organizationId } = captureAuthDataScope();
  const lista: CobroPendiente[] = [];
  if (!userId || !organizationId) return { lista, ilegibles: false };
  const storage = getStorageRef("local");
  if (!storage) return { lista, ilegibles: true };
  const prefijo = PREFIJO + JSON.stringify([userId, organizationId]).slice(0, -1) + ",";
  let ilegibles = false;
  try {
    for (let i = 0; i < storage.length; i++) {
      const clave = storage.key(i);
      if (!clave?.startsWith(prefijo)) continue;
      try {
        const p = leer(clave).pendiente;
        if (!p) continue;
        const destino = PREFIJO + JSON.stringify([userId, organizationId, p.datos.tipo, destinoCobro(p.datos)]);
        if (clave === destino) lista.push(p);
        else ilegibles = true;
      } catch {
        // Conservar la clave dañada para bloquear sólo su captura.
        ilegibles = true;
      }
    }
  } catch {
    ilegibles = true;
  }
  return { lista, ilegibles };
}

export function listarCobrosPendientes() {
  return leerCobrosPendientes().lista;
}

export function cobroRevertido(error: unknown) {
  return error != null && typeof error === "object" && "message" in error
    && /^LC_COBRO_(LOTE_)?REVERTIDO:/.test(String(error.message));
}

// Errores anteriores a la comprobación de la llave (p. ej. cambio de rol)
// no resuelven la incertidumbre de una petición anterior.
function rechazoSeguro(error: unknown, recuperando: boolean) {
  if (!error || typeof error !== "object" || !("code" in error)) return false;
  const mensaje = "message" in error ? String(error.message) : "";
  if (cobroRevertido(error)) return true;
  if (/INTENTO_DISTINTO|EN_PROCESO|IDEMPOTENCIA|REPARACION_PENDIENTE/.test(mensaje)) return false;
  const codigo = String(error.code);
  if (codigo === "55P03") return !recuperando && mensaje.startsWith("LC_EMBARQUE_EN_USO:");
  if (recuperando) {
    // Sólo rechazos posteriores al lookup/claim. Una reparación bancaria
    // fallida sobre un pago ya aplicado se identifica por separado en SQL.
    if (codigo === "23514") return /^LC_(PAGO_SOBREPAGO|PAGO_FACTURA_NO_VIVA|COBRO_CUENTA_INACTIVA):/.test(mensaje);
    if (codigo === "22023") return /^LC_(CUENTA_NO_ENCONTRADA|PAGO_(TC_REQUERIDO|CRUCE_NO_SOPORTADO)):/.test(mensaje);
    if (codigo === "42501") return mensaje.startsWith("LC_COBRO_LOTE_FECHA_PREVIA_EMISION:");
    return codigo === "P0001" && /^LC_(PAGO_EXCEDE_SALDO|COBRO_LOTE_(EXCEDE_SALDO|CUENTA_(DIVISA|INACTIVA|INVALIDA)|FACTURA_INVALIDA)):/.test(mensaje);
  }
  return /^(P0001|42501|(?:22|23)[A-Z0-9]{3})$/.test(codigo);
}

function sinRespuesta(error: unknown) {
  return error instanceof TypeError || (error instanceof Error && !("code" in error));
}

function validarIntento(apertura: NonNullable<Apertura>, datos: CapturaCobro) {
  const { scope, clave, confirmado } = apertura;
  scope.assertCurrent();
  const estado = leer(clave);
  if (estado.confirmado !== confirmado) {
    throw new ErrorIntentoCobro("Ya se confirmó un cobro. Revisa el saldo y vuelve a abrir el formulario para registrar otro.");
  }
  const anterior = estado.pendiente;
  if (apertura.recuperarId && anterior?.id !== apertura.recuperarId) {
    throw new ErrorIntentoCobro("Este intento ya se resolvió. Consulta el historial de pagos.");
  }
  if (anterior && JSON.stringify(anterior.datos) !== JSON.stringify(datos)) {
    throw new ErrorIntentoCobro("Hay otro cobro por confirmar. En Cobranza, usa Recuperar cobro antes de cambiar la captura.");
  }
  return anterior;
}

async function enviar<T>(apertura: NonNullable<Apertura>, solicitud: Solicitud<T>) {
  const { scope, clave, confirmado } = apertura;
  const datos = solicitud.contenido;
  const anterior = validarIntento(apertura, datos);
  const marcador = await claveMarcadorIntento(clave, {
    ...datos, referencia: datos.referencia.trim(), notas: datos.tipo === "lote" ? datos.notas : undefined,
  });
  scope.assertCurrent();
  const previo = anterior?.id ?? leerMarcadorIntento(marcador);
  const candidato = solicitud.propuesto;
  const id = previo ?? (candidato && candidato !== confirmado ? candidato : newRequestId());
  guardarMarcadorIntento(marcador, id);
  guardar(clave, { confirmado, pendiente: { id, datos: solicitud.contenido } });
  try {
    const resultado = await solicitud.enviar(id);
    scope.assertCurrent();
    guardar(clave, { confirmado: id, pendiente: null });
    borrarMarcadorIntento(marcador, id);
    return { resultado, recuperado: !!previo };
  } catch (error) {
    if (scope.isCurrent() && rechazoSeguro(error, !!previo)) {
      guardar(clave, { confirmado, pendiente: null });
      borrarMarcadorIntento(marcador, id);
    } else if (scope.isCurrent() && sinRespuesta(error)) {
      throw new ErrorIntentoCobro("No se confirmó la respuesta del cobro. En Cobranza, usa Recuperar cobro para verificarlo.", { cause: error });
    }
    throw error;
  }
}

export async function ejecutarIntentoCobro<T>(apertura: Apertura, solicitud: Solicitud<T>) {
  if (!apertura || apertura.destino !== solicitud.destino) {
    throw new ErrorIntentoCobro("No se pudo verificar el cobro de esta organización. Revisa el historial antes de volver a abrirlo.");
  }
  const contenido = capturaCobro.parse(solicitud.contenido);
  if (contenido.tipo !== apertura.clase || destinoCobro(contenido) !== apertura.destino) {
    throw new ErrorIntentoCobro("Cambió el destino del cobro.");
  }
  return conBloqueoPago(apertura.clave, () => enviar(apertura, { ...solicitud, contenido }));
}
