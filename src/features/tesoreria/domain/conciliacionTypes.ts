/** Tipos compartidos del sugeridor de conciliación bancaria. */
import type { Moneda, Tables } from "@/types/db";

/** Indicadores de lectura. El estado original del movimiento permanece intacto. */
export interface IndicadoresAuxiliar {
  /** La reserva protege el abono desde antes de confirmarse la aplicación del REP. */
  repAgrupado?: { folio: string | null };
  reintegroConciliado?: boolean;
}

// `_banco_reintegro_conciliado` es un campo calculado privado de la base (sin permiso para los
// roles de API), así que nunca llega en las lecturas del auxiliar: se excluye del tipo de dominio.
export type MovimientoBBVA = Omit<Tables<"bbva_movimientos">, "_banco_reintegro_conciliado"> &
  IndicadoresAuxiliar;

export interface Candidato {
  tipo: "cxc" | "cxp";
  pago_id: string;
  fecha: string;
  referencia: string;
  monto: number;
  moneda: string;
  contraparte: string; // cliente o proveedor
  contraparteId?: string;
  factura?: string;
  delta_dias: number;
  delta_monto: number;
}

/** Monedas soportadas por el enum `moneda` de la base (alias central). */
export type MonedaSoportada = Moneda;

/** Sugerencias + señal de que la ventana tenía más candidatos que el tope. */
export interface SugerenciasResultado {
  candidatos: Candidato[];
  /** `true` = la lista está recortada; la unicidad NO quedó comprobada. */
  truncado: boolean;
}
