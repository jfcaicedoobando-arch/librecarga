/**
 * Clave y normalización de la meta de facturación mensual (MXN) por organización.
 */
export const META_FACTURACION_CATEGORIA = "comercial";
export const META_FACTURACION_CLAVE = "meta_facturacion_mensual_mxn";

export function normalizarMetaFacturacion(valor: unknown): number | null {
  if (valor === null || valor === undefined || valor === "") return null;
  const numero = typeof valor === "number" ? valor : Number(valor);
  if (!Number.isFinite(numero) || numero <= 0) return null;
  return numero;
}
