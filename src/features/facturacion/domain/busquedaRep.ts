import { z } from "zod";

/** El histórico escribe P-187 y el seguimiento escribe P187. */
export function folioRepExacto(texto: string) {
  const partes = /^([A-Za-z]{1,25})-?([1-9]\d{0,9})$/.exec(texto.trim());
  if (!partes || Number(partes[2]) > 2147483647) return null;
  const serie = partes[1].toUpperCase();
  return { compacto: serie + partes[2], separado: serie + "-" + partes[2] };
}

export function terminoRep(texto: string) {
  const valor = texto.trim();
  return z.guid().safeParse(valor).success ? valor.toUpperCase() : folioRepExacto(valor)?.compacto ?? null;
}
