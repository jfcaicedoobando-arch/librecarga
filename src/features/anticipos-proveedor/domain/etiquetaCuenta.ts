/** Etiqueta de cuenta bancaria sin repetir el banco (extraído para react-refresh). */
export interface CuentaOption {
  id: string;
  alias: string | null;
  numero_cuenta?: string | null;
  banco: string;
  moneda: string;
}

/** Normaliza para comparar sin acentos ni mayúsculas. */
function normalizar(texto: string) {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Etiqueta de cuenta sin repetir el banco: muchos alias ya lo incluyen
 * (alias "BASE USD" + banco "BASE" mostraba "BASE USD — BASE (USD)").
 */
export function etiquetaCuenta(c: CuentaOption) {
  const alias = (c.alias ?? "").trim();
  const banco = (c.banco ?? "").trim();
  const numero = (c.numero_cuenta ?? "").replace(/[^0-9]/g, "");
  const final = numero.slice(-4);
  if (banco && final.length === 4 && normalizar(alias) === normalizar([banco, c.moneda, final].join(" "))) {
    return [banco, final, c.moneda].join(" · ");
  }
  const terminacion = numero.length >= 4 ? " · •" + numero.slice(-4) : "";
  const nombre = !alias ? banco : !banco || normalizar(alias).includes(normalizar(banco))
    ? alias : alias + " — " + banco;
  return nombre + terminacion + " (" + c.moneda + ")";
}
