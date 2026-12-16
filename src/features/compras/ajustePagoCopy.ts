export const AJUSTE_NO_MONETARIO = "Ajuste no monetario";

export const APLICACION_ANTICIPO = "Aplicación de anticipo";

interface Movimiento {
  es_ajuste: boolean;
  es_anticipo_aplicado: boolean;
  metodo_pago: string;
}

export function tipoNoMonetario(pago: Movimiento) {
  if (pago.es_anticipo_aplicado) return APLICACION_ANTICIPO;
  if (pago.es_ajuste) return AJUSTE_NO_MONETARIO;
  return null;
}

export function metodoVisible(pago: Movimiento) {
  return tipoNoMonetario(pago) ?? pago.metodo_pago;
}
