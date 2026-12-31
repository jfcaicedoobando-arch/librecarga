import * as pago from "../../../supabase/functions/_shared/formaMetodoPago";

export type { IssueFormaMetodo, MetodoPagoSat } from "../../../supabase/functions/_shared/formaMetodoPago";

export const {
  FORMA_PAGO_POR_DEFINIR,
  CLAVES_FORMA_PAGO_SAT,
  MSG_METODO_PAGO_REQUERIDO,
  MSG_FORMA_PAGO_REQUERIDA,
  MSG_FORMA_PAGO_DESCONOCIDA,
  MSG_PPD_REQUIERE_99,
  MSG_PUE_REQUIERE_FORMA_REAL,
  normalizarClaveFormaPago,
  esMetodoPagoSat,
  validarFormaMetodoPago,
  formaPagoParaMetodo,
} = pago;
