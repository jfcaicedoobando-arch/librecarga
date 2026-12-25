/**
 * Tipos compartidos de pagos a proveedor (CxP). Módulo sin dependencias
 * de red para que otros módulos (bitácora, validaciones) no importen el
 * service completo.
 */
import type { Tables } from "@/integrations/supabase/types";
import type { AplicacionAnticipoOrigen } from "../domain/pagoAnticipoOrigen";

export type PagoProveedor = Tables<"pagos_proveedor">;

type MovimientoPagoProveedor = {
  id: string;
  fecha: string;
  concepto: string | null;
  referencia: string | null;
  cargo: number | string;
  cuentas_bancarias?: { moneda: string } | null;
  abono: number | string;
  origen?: string | null;
  hash_dedupe?: string | null;
  estado_conciliacion: "Pendiente" | "Conciliado" | "Ignorado";
  deleted_at?: string | null;
};

export type PagoProveedorConMov = PagoProveedor & {
  anticipos_aplicaciones?: AplicacionAnticipoOrigen[] | null;
  bbva_movimientos: MovimientoPagoProveedor[] | null;
  pagos_proveedor_lote?: { bbva_movimientos: MovimientoPagoProveedor[] } | null;
};

export interface RegistrarPagoProveedorInput {
  proveedor_factura_id: string;
  fecha_pago: string;
  monto: number;
  moneda: PagoProveedor["moneda"];
  /** TC MXN por 1 USD. `null` cuando el pago y la factura son MXN (no aplica). Debe ser > 0 si se envía (check `pagos_proveedor_tc_pos`). */
  tipo_cambio_usd: number | null;
  metodo_pago: string;
  referencia?: string;
  cuenta_bancaria_id?: string | null;
  notas?: string;
  /** Si la factura es USD y se paga en MXN, esta es la diferencia respecto al TC original. */
  diferencia_cambiaria_mxn?: number | null;
  /** BL-14: UUID por intento de submit; el UNIQUE parcial de BD absorbe retries duplicados. */
  client_request_id?: string | null;
}
