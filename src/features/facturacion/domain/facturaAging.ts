import { tieneSaldoMonetario } from "@/lib/financial/toleranciaPago";
/**
 * Aging de mora para el detalle de factura CxC. Re-exporta el canon compartido
 * (`@/lib/domain/facturaDiasVencido`) para que otras features no importen
 * `facturacion/domain` directamente.
 */
export { calcularDiasVencidoFactura } from "@/lib/domain/facturaDiasVencido";

/**
 * Determina si el botón "Enviar recordatorio" debe mostrarse: sólo con
 * saldo pendiente, factura vigente (no cancelada/sustituida) y CFDI timbrado
 * (nunca en borrador sin timbrar). El permiso de cobranza (`canRegistrarCobro`)
 * se evalúa fuera de este helper.
 */
export function puedeEnviarRecordatorio(params: {
  saldo: number;
  estaCancelada: boolean;
  esBorrador?: boolean;
  uuidFiscal?: string | null;
}): boolean {
  if (params.estaCancelada || params.esBorrador) return false;
  if (params.uuidFiscal !== undefined && !params.uuidFiscal) return false;
  return tieneSaldoMonetario(params.saldo);
}
