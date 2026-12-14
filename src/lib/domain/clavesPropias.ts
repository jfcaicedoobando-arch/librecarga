/** Claves enumerables propias de catálogos y formularios locales con forma conocida. */
export function clavesPropias<T extends object>(objeto: T) {
  const claves: Extract<keyof T, string>[] = [];
  for (const clave in objeto) if (Object.hasOwn(objeto, clave)) claves.push(clave);
  return claves;
}
