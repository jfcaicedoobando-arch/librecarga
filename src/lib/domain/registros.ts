/** Valida las columnas fuera de su contrato antes de acceder a datos de Supabase o JSON. */
export function esRegistro(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

/** No descartar filas inválidas: un resultado parcial falsearía el total del periodo. */
export function filasDeRegistros(valor: unknown): Record<string, unknown>[] {
  if (valor == null) return [];
  if (!Array.isArray(valor) || !valor.every(esRegistro)) {
    throw new Error("La consulta devolvió registros con formato inválido.");
  }
  return valor;
}

export function registroOpcional(valor: unknown): Record<string, unknown> | null {
  if (valor == null) return null;
  if (!esRegistro(valor)) throw new Error("El registro relacionado tiene un formato inválido.");
  return valor;
}
