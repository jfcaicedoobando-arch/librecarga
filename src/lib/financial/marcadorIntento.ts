import { z } from "zod";
import { getStorageRef, safeLocalStorage } from "@/lib/browserStorage";

const uuid = z.string().uuid();
const mensaje = "No se pudo verificar el intento de pago. Comprueba el almacenamiento y el historial antes de reintentar.";

/**
 * Sobrevive al cierre de sesión sólo la llave aleatoria de un envío incierto.
 * El ámbito incluye flujo, usuario, organización y destino. El contenido es
 * el de la RPC sin la llave de idempotencia, con su reparto ya ordenado.
 * Quien llama serializa lectura, adopción y escritura bajo el mismo Web Lock.
 */
export async function claveMarcadorIntento(ambito: string, contenido: unknown): Promise<string> {
  const texto = JSON.stringify([ambito, contenido], (_, valor: unknown) => {
    if (!valor || typeof valor !== "object" || Array.isArray(valor)) return valor;
    return Object.fromEntries(Object.entries(valor).sort(([a], [b]) => a < b ? -1 : Number(a > b)));
  });
  const bytes = new TextEncoder().encode(texto);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return "lc:intento:v1:" + Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
}

export function leerMarcadorIntento(clave: string): string | null {
  try {
    const valor = getStorageRef("local")?.getItem(clave);
    if (valor === null) return null;
    return uuid.parse(valor);
  } catch {
    throw new Error(mensaje);
  }
}

export function guardarMarcadorIntento(clave: string, requestId: string): void {
  const previo = leerMarcadorIntento(clave);
  if (previo === requestId) return;
  if (previo || !uuid.safeParse(requestId).success) throw new Error(mensaje);
  safeLocalStorage.setItem(clave, requestId);
  if (leerMarcadorIntento(clave) !== requestId) throw new Error(mensaje);
}

export function borrarMarcadorIntento(clave: string, requestId: string): void {
  if (safeLocalStorage.getItem(clave) === requestId) safeLocalStorage.removeItem(clave);
}
