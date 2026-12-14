/** Normaliza la entrada antes de validar correo, acceso y duplicados en cada flujo. */
export function leerDestinatarios(raw: unknown) {
  const lista: { email: string; nombre?: string }[] = [];
  if (!Array.isArray(raw)) return lista;
  for (const fila of raw) {
    if (!fila || typeof fila !== "object" || typeof fila.email !== "string") continue;
    const { email, nombre } = fila;
    lista.push(typeof nombre === "string" ? { email, nombre } : { email });
  }
  return lista;
}
