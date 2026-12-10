/** Captura de pesos de Pricing. La RPC de envío valida la misma gramática. */
const NUMERO = /^(?:[0-9]+(?:[.,][0-9]+)?|[.][0-9]+|[0-9]{1,3}(?:,[0-9]{3})+(?:[.][0-9]+)?)$/;
const AMBIGUO = /^[0-9]+,[0-9]{3}$/;
export const AYUDA_PESO = "Escribe un peso positivo. Usa 2.5 para dos y medio o 2500 para dos mil quinientos.";

export function leerPesoSolicitud(valor?: string | null): number | null {
  const texto = valor?.trim() ?? "";
  if (texto.length > 300 || AMBIGUO.test(texto) || !NUMERO.test(texto)) return null;
  const normalizado = texto.includes(".") || texto.indexOf(",") !== texto.lastIndexOf(",")
    ? texto.replaceAll(",", "") : texto.replace(",", ".");
  const peso = Number(normalizado);
  return Number.isFinite(peso) && peso > 0 ? peso : null;
}

export function errorPesoSolicitud(valor?: string | null): string | undefined {
  if (!valor?.trim() || leerPesoSolicitud(valor) !== null) return undefined;
  return AMBIGUO.test(valor.trim())
    ? "Aclara el peso. Usa un punto para decimales o escribe los miles sin coma."
    : AYUDA_PESO;
}
