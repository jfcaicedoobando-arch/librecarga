export function paginaConConteo<T>(rows: T[], count: number | null) {
  if (count == null) throw new Error("Falta el conteo del histórico de Compras. Vuelve a cargar la consulta.");
  return { rows, count };
}

/** Lee hasta alcanzar el conteo filtrado, incluso si el servidor reduce el tamaño de página. */
export async function historicoCompleto<T>(
  pagina: (range: { from: number; to: number }) => Promise<{ rows: T[]; count: number }>,
  tamanoPagina: number,
): Promise<T[]> {
  const acumuladas: T[] = [];
  let totalEsperado: number | undefined;
  for (;;) {
    const from = acumuladas.length;
    const { rows, count } = await pagina({ from, to: from + tamanoPagina - 1 });
    if (totalEsperado !== undefined && count !== totalEsperado) {
      throw new Error("Cambió el histórico de Compras durante la lectura. Vuelve a cargar la consulta.");
    }
    totalEsperado = count;
    acumuladas.push(...rows);
    if (acumuladas.length >= count) return acumuladas;
    if (!rows.length) throw new Error("No se pudo completar la lectura del histórico de Compras.");
  }
}
