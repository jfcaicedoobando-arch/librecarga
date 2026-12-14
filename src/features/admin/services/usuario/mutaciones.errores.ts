/**
 * Lectura del motivo real de un error de la edge function `user-management`.
 *
 * `supabase.functions.invoke` colapsa cualquier respuesta no-2xx en el mensaje
 * genérico "Edge Function returned a non-2xx status code": el motivo real viaja
 * en el cuerpo (`FunctionsHttpError.context`). Sin esta lectura el usuario ve
 * "el servicio rechazó la solicitud, intenta más tarde" y reintenta en vano
 * cuando en realidad el correo capturado es inválido.
 */
import { FunctionsHttpError } from "@supabase/supabase-js";

/** Traducciones de mensajes del proveedor de identidad a español mexicano. */
const TRADUCCIONES: ReadonlyArray<{ patron: RegExp; mensaje: string }> = [
  {
    patron: /unable to validate email address|invalid email|email.*invalid format/i,
    mensaje: "El correo electrónico no tiene un formato válido. Revísalo y vuelve a intentarlo.",
  },
  {
    patron: /password.*(short|length|weak)/i,
    mensaje: "La contraseña no cumple con la política mínima de seguridad.",
  },
  {
    patron: /rate limit|too many requests/i,
    mensaje: "Demasiados intentos seguidos. Espera un minuto y vuelve a intentarlo.",
  },
];

/** Heurística mínima: ¿el motivo ya viene redactado en español (es-MX)? */
const PISTAS_ES =
  /[áéíóúñÁÉÍÓÚÑ¿¡]|\b(no|sin|ya|debe|error|usuario|organizaci|contrase|correo|permiso|inv[aá]lid|activa|encontrad|existe)/i;

/**
 * Aplica las traducciones conocidas. Ola 13 · R4UX-04: si el motivo no está
 * catalogado y viene en inglés (del proveedor de identidad), se envuelve con
 * copy en español; los mensajes que ya vienen en español (propios del backend)
 * se conservan tal cual. El motivo original queda en consola para diagnóstico.
 */
export function traducirMensajeEdge(mensaje: string): string {
  const encontrada = TRADUCCIONES.find((t) => t.patron.test(mensaje));
  if (encontrada) return encontrada.mensaje;
  if (PISTAS_ES.test(mensaje)) return mensaje;
  console.warn("[traducirMensajeEdge] motivo no catalogado del proveedor de identidad:", mensaje);
  return `El servicio de identidad rechazó la solicitud: ${mensaje}`;
}

function extraerDeCuerpo(texto: string): string | null {
  try {
    const parsed: unknown = JSON.parse(texto);
    if (!parsed || typeof parsed !== "object") return null;
    const valor = ("error" in parsed ? parsed.error : null) ?? ("message" in parsed ? parsed.message : null);
    return typeof valor === "string" && valor.trim() ? valor.trim() : null;
  } catch {
    // Cuerpo no-JSON (HTML de gateway, texto plano): sólo sirve si es corto.
    const plano = texto.trim();
    return plano && plano.length <= 300 && !plano.startsWith("<") ? plano : null;
  }
}

/**
 * Convierte el error de `functions.invoke` en un `Error` con el motivo real.
 * `fallback` se usa sólo cuando no hay cuerpo legible (caída de red/gateway).
 */
export async function errorDeEdgeFunction(error: unknown, fallback: string): Promise<Error> {
  if (error instanceof FunctionsHttpError) {
    try {
      const motivo = extraerDeCuerpo(await error.context.text());
      if (motivo) return new Error(traducirMensajeEdge(motivo));
    } catch {
      // Cuerpo ya consumido o ilegible: se cae al fallback.
    }
  }
  const mensaje = error instanceof Error ? error.message : "";
  const esGenerico = !mensaje || /non-2xx status code/i.test(mensaje);
  return new Error(esGenerico ? fallback : traducirMensajeEdge(mensaje));
}
