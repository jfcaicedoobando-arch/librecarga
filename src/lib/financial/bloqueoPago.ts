/** Serializa lecturas y escrituras de una misma operación entre pestañas del origen. */
export function conBloqueoPago<T>(clave: string, accion: () => T | Promise<T>): Promise<T> {
  if (!navigator.locks) throw new Error("Este navegador no permite coordinar el pago entre pestañas.");
  return navigator.locks.request(clave, accion);
}
