import { LC_CODE_MESSAGES_CONCILIACION } from "./lcCodeMessages.conciliacion";

/** Mensajes de tesorería para lcCodeMessages.ts. Incluye cuentas, divisas, anticipos y pagos. */
export const LC_CODE_MESSAGES_TESORERIA: Record<string, string> = {
  ...LC_CODE_MESSAGES_CONCILIACION,
  LC_PAGO_LOTE_NO_EDITABLE: "Esta aplicación pertenece a un lote y debe conservar su distribución.",
  LC_PAGO_LOTE_NO_ELIMINABLE: "Esta aplicación pertenece a un lote y no se puede eliminar por separado.",
  LC_PAGO_LOTE_REVISAR: "Revisa el cargo compartido del lote en Tesorería.",
  LC_MOVIMIENTO_EFECTIVO: "El pago en efectivo queda fuera de la conciliación bancaria.",
  LC_MOVIMIENTO_PAGO_NO_CONCILIABLE:
    "Para el lote, revisa su cargo compartido. Los pagos en efectivo quedan fuera de la conciliación bancaria.",
  // ── App-raised (no vienen de la BD) ────────────────────────────────────
  LC_FACTURA_CON_REP_VIVO:
    "La factura tiene un complemento de pago (REP) vivo. Cancela primero el REP para continuar.",
  LC_MOVIMIENTO_YA_VINCULADO:
    "El movimiento bancario ya está vinculado a otro pago. Desvincúlalo antes de reutilizarlo.",
  // Ola E2 · A (N11): el importe del movimiento debe coincidir con el del pago.
  LC_MOVIMIENTO_MONTO_MISMATCH:
    "El importe del movimiento bancario no coincide con el del pago. Registra un pago por el importe real del movimiento o corrige el movimiento antes de conciliar.",


  // N3 (v13.823.386): candados de fecha del movimiento capturado a mano.
  LC_MOVIMIENTO_MANUAL_FECHA_REQUERIDA:
    "Captura la fecha del movimiento bancario.",
  LC_MOVIMIENTO_MANUAL_FECHA_FUTURA:
    "La fecha del movimiento no puede ser futura: usa la fecha real en la que ocurrió en el banco.",
  LC_MOVIMIENTO_MANUAL_FECHA_ANTES_CORTE:
    "La fecha del movimiento es anterior al corte de saldo inicial de la cuenta. Ajusta la fecha o el saldo inicial de la cuenta.",
  // N5 (v13.823.386): sentido bancario al conciliar.
  LC_CONCILIACION_CONCURRENTE:
    "El movimiento cambió mientras conciliabas. Recarga e inténtalo de nuevo.",
  LC_MOVIMIENTO_COBRO_EFECTIVO: "Este cobro se registró en efectivo. Selecciona un cobro bancario para conciliar el depósito.",
  LC_MOVIMIENTO_CUENTA_COBRO: "La cuenta del cobro no coincide con la del depósito. Verifica la cuenta antes de conciliar.",
  LC_MOVIMIENTO_SENTIDO_COBRO:
    "Un cobro de cliente sólo se concilia con un depósito (abono) en la cuenta. Este movimiento es un cargo (salida de dinero).",
  LC_MOVIMIENTO_SENTIDO_DEVOLUCION:
    "La devolución de un anticipo se registra como depósito en la cuenta, no como retiro. Revisa el sentido del movimiento.",
  LC_MOVIMIENTO_ANTICIPO_DEVOLUCION_INVALIDA:
    "Ese depósito sólo procede si el anticipo está devuelto por el mismo importe. Registra primero la devolución del anticipo.",
  LC_MOVIMIENTO_SENTIDO_PAGO:
    "Un pago a proveedor sólo se concilia con un retiro (cargo) de la cuenta. Este movimiento es un abono (entrada de dinero).",

  // ── Tesorería · cuentas bancarias / ejecución de pago (Q-15.2) ─────────
  LC_CUENTA_NO_EXISTE: "La cuenta bancaria no existe o fue eliminada.",
  LC_CUENTA_ORG_MISMATCH: "La cuenta bancaria pertenece a otra organización.",
  LC_PAGO_CUENTA_INEXISTENTE: "La cuenta bancaria del pago no existe o fue eliminada.",
  LC_PAGO_CUENTA_OTRA_ORG: "La cuenta bancaria del pago pertenece a otra organización.",
  LC_PAGO_CUENTA_INACTIVA: "La cuenta bancaria del pago está inactiva. Elige una cuenta activa.",
  LC_MOVIMIENTO_CUENTA_INACTIVA: "La cuenta bancaria está inactiva. Elige una cuenta activa.",
  LC_MOVIMIENTO_CUENTA_OTRA_ORG: "La cuenta bancaria pertenece a otra organización.",
  LC_PAGO_MONEDA_CAMBIO:
    "Cambió la moneda de la factura. Revisa los pagos anteriores y vuelve a abrir el registro con la moneda y el tipo de cambio actualizados.",
  LC_PAGO_INTENTO_DISTINTO:
    "Estos datos difieren del pago original. Revisa el registro de la factura antes de iniciar otro pago.",
  LC_PAGO_MONEDA_CUENTA_MISMATCH:
    "La moneda de la cuenta bancaria no coincide con la de la factura.",
  LC_ANTICIPO_DEVOLUCION_REGISTRADA:
    "No se puede anular esta aplicación porque el remanente del anticipo ya fue devuelto.",
  LC_CUENTA_SALDO_INSUFICIENTE: "El saldo de la cuenta bancaria es insuficiente para esta operación.",

  // ── Divisas / tipo de cambio ───────────────────────────────────────────
  LC_MONEDA_NO_SOPORTADA: "Moneda no soportada por el sistema.",
  LC_TC_REQUERIDO: "Captura el tipo de cambio del día.",
  LC_TC_NO_DISPONIBLE:
    "El tipo de cambio de la factura no está disponible. Refresca antes de emitir la nota de crédito.",
  LC_TC_DOF_NO_DISPONIBLE:
    "No fue posible obtener el tipo de cambio del DOF. Intenta de nuevo en unos segundos.",
  // ── Segregación de funciones (SoD) · Q-04 ──────────────────────────────
  LC_SOD_VIOLATION:
    "Segregación de funciones: quien captura una factura de proveedor no puede aprobarla, y el rol Tesorero no aprueba facturas. Pide la aprobación a Contabilidad o a un administrador.",
  // ── Conciliación de tesorería · CxP ────────────────────────────────────
  LC_CONCILIACION_SIN_ALCANCE:
    "Indica un proveedor o una factura para conciliar la tesorería.",
  // ── Anticipos a proveedor ──────────────────────────────────────────────
  LC_ANTICIPO_CUENTA_REQUERIDA:
    "Selecciona la cuenta bancaria de la que sale el anticipo.",
  LC_ANTICIPO_CUENTA_INVALIDA: "La cuenta bancaria del anticipo no existe.",
  LC_ANTICIPO_CUENTA_OTRA_ORG:
    "La cuenta bancaria pertenece a otra organización.",
  LC_ANTICIPO_CUENTA_DIVISA:
    "La moneda de la cuenta no coincide con la del anticipo.",
  LC_MOVIMIENTO_ANTICIPO_INEXISTENTE:
    "No se encontró el movimiento bancario del anticipo.",

  // ── Pago en lote a proveedor ───────────────────────────────────────────
  LC_LOTE_MINIMO_FACTURAS: "Selecciona al menos dos facturas para pagar en lote.",
  LC_LOTE_MONTO_INVALIDO:
    "El importe del lote debe ser mayor a cero y cubrir los renglones capturados.",
  LC_LOTE_FACTURA_INVALIDA:
    "Una de las facturas del lote no existe o ya no está por pagar.",
  LC_LOTE_PROVEEDOR_NO_EXISTE: "El proveedor del lote no existe.",
  LC_LOTE_PROVEEDOR_OTRA_ORG: "El proveedor pertenece a otra organización.",
  LC_LOTE_SIN_ROL: "No tienes permisos para registrar pagos en lote.",
  LC_LOTE_CUENTA_REQUERIDA:
    "Selecciona la cuenta bancaria de la que sale el pago en lote.",
  LC_LOTE_CUENTA_INVALIDA: "La cuenta bancaria del lote no existe.",
  LC_LOTE_CUENTA_OTRA_ORG: "La cuenta bancaria pertenece a otra organización.",
  LC_LOTE_CUENTA_DIVISA:
    "La moneda de la cuenta no coincide con la del pago en lote.",
  LC_LOTE_TC_REQUERIDO:
    "Falta el tipo de cambio para el pago en lote. Inténtalo de nuevo en unos minutos o captúralo manualmente.",
  LC_LOTE_FACTURA_MONEDA:
    "Una factura del lote está en otra moneda. Captura el tipo de cambio o retírala del lote.",
  LC_MOVIMIENTO_LOTE_INEXISTENTE:
    "No se encontró el movimiento bancario del pago en lote.",


  // ── Estado de cuenta bancario ──────────────────────────────────────────
  LC_IMPORTACION_REVISION_CAMBIO:
    "Los datos bancarios cambiaron desde la revisión. Cancela y carga el archivo de nuevo para revisar las coincidencias antes de confirmar.",
  LC_IMPORTACION_REVISION_INVALIDA:
    "No se pudo validar la revisión del archivo. Cancela y vuelve a cargarlo antes de confirmar la importación.",
  LC_CUENTA_NO_ENCONTRADA: "La cuenta bancaria no existe o fue eliminada.",
  LC_ESTADO_CUENTA_PARAMS:
    "Faltan datos para generar el estado de cuenta (cuenta y rango de fechas).",
  LC_ESTADO_CUENTA_RANGO:
    "El rango de fechas del estado de cuenta es inválido: la fecha inicial debe ser anterior a la final.",
  LC_ESTADO_CUENTA_SIN_ACCESO:
    "No tienes permisos para consultar el estado de cuenta de esta cuenta bancaria.",
  // ── Libro de pagos y detalle del pago ──────────────────────────────────
  LC_LIBRO_PAGOS_PARAMS:
    "Faltan datos para consultar el libro de pagos (rango de fechas).",
  LC_LIBRO_PAGOS_RANGO:
    "El rango de fechas del libro de pagos es inválido: la fecha inicial debe ser anterior a la final.",
  LC_LIBRO_PAGOS_SIN_ORG:
    "Tu usuario no tiene una organización activa para consultar el libro de pagos.",
  LC_PAGO_DETALLE_PARAMS:
    "Faltan datos para abrir el detalle del pago (tipo e identificador).",
  LC_PAGO_DETALLE_TIPO: "El tipo de pago solicitado no es válido.",
  LC_PAGO_DETALLE_NO_ENCONTRADO: "El pago no existe o fue eliminado.",
  LC_PAGO_DETALLE_SIN_ORG:
    "Tu usuario no tiene una organización activa para consultar el detalle del pago.",
  LC_PAGO_DETALLE_SIN_ACCESO: "No tienes permisos para ver el detalle de este pago.",
  // ── BL02–BL15 · Idempotencia y candados de pagos ───────────────────────
  LC_LOTE_EN_PROCESO:
    "Este pago en lote ya está en proceso. Espera unos segundos y verifica el historial antes de reintentar.",
  LC_LOTE_FACTURA_NO_VIVA:
    "Una de las facturas del lote está cancelada o eliminada y no admite pagos. Retírala del reparto.",
  LC_ANTICIPO_EN_PROCESO:
    "Esta aplicación de anticipo ya está en proceso. Espera unos segundos y verifica antes de reintentar.",
  // Ronda v3 · F2 — la devolución de anticipo debe ser por el saldo completo.
  LC_ANTICIPO_MEDIO_DEVOLUCION: "Selecciona si recibiste la devolución en efectivo o por depósito bancario.",
  LC_ANTICIPO_EFECTIVO_CON_CUENTA: "La devolución en efectivo no lleva cuenta bancaria.",
  LC_ANTICIPO_DEVOLUCION_TOTAL:
    "La devolución debe ser por el saldo completo del anticipo; no se permiten devoluciones parciales.",
  LC_ANTICIPO_FACTURA_NO_VIVA:
    "La factura está cancelada o eliminada y no admite aplicación de anticipos.",
  LC_PAGO_PROGRAMADO_EN_PROCESO:
    "Este pago programado ya está en proceso. Espera unos segundos y verifica antes de reintentar.",
  LC_PAGO_PROV_FACTURA_NO_VIVA:
    "La factura de proveedor está cancelada o eliminada y no admite pagos.",
  LC_LIQUIDACION_EN_PROCESO:
    "Esta liquidación ya está en proceso. Espera unos segundos y verifica antes de reintentar.",
  // ── Ola 2 · O2.5–O2.6 · Anticipos idempotentes y ciclo de liquidaciones ──
  LC_LIQUIDACION_NO_EXISTE: "La liquidación de comisiones no existe o fue eliminada.",
  LC_LIQUIDACION_OTRA_ORG: "La liquidación pertenece a otra organización.",
  LC_LIQUIDACION_SIN_ROL:
    "Sólo administración, contabilidad o tesorería pueden pagar o cancelar liquidaciones de comisión.",
  LC_LIQUIDACION_SIN_APROBAR:
    "Gerencia o Administración debe revisar y aprobar la liquidación antes de registrar su pago.",
  LC_LIQUIDACION_APROBAR_SIN_ROL: "Sólo gerencia o administración pueden aprobar liquidaciones de comisión.",
  LC_LIQUIDACION_YA_PAGADA:
    "Esta liquidación ya tiene un pago registrado; revisa el listado antes de volver a pagarla.",
  LC_LIQUIDACION_CANCELADA:
    "La liquidación está cancelada. Genera una liquidación nueva para pagar esas comisiones.",
  LC_LIQUIDACION_PAGADA_NO_CANCELABLE:
    "La liquidación ya fue pagada; registra el ajuste en la siguiente liquidación en lugar de cancelarla.",
  LC_LIQUIDACION_FECHA_FUTURA: "La fecha del pago de la liquidación no puede ser futura.",
  LC_LIQUIDACION_MOTIVO_REQUERIDO: "Captura el motivo de la cancelación de la liquidación.",
  // FIX3 · M-4 — guard de fecha del cobro/pago contra la emisión del CFDI.
  LC_PAGO_FECHA_PREVIA_EMISION:
    "La fecha del pago no puede ser anterior a la fecha de emisión de la factura.",
  // B-4 (v14-2) — PUE de una sola exhibición.
  LC_PAGO_PUE_EXHIBICION_UNICA:
    "Esta factura es PUE (una sola exhibición) y ya tiene un pago registrado. Cancela el pago previo si fue un error.",
  LC_PAGO_PUE_DEBE_LIQUIDAR_TOTAL:
    "Esta factura es PUE: registra en una sola exhibición el saldo neto pendiente, considerando las notas de crédito vigentes.",
  LC_CONCILIACION_ALCANCE_INVALIDO:
    "La factura no pertenece al proveedor y organización indicados. Revisa el alcance de la conciliación.",
  // ── Ola E4 · candados de inmutabilidad bancaria y de comisiones ──
  LC_MOVIMIENTO_INMUTABLE:
    "El importe, la fecha y la cuenta de un movimiento bancario no se pueden editar. Cancela el movimiento y captúralo de nuevo.",
  LC_MOVIMIENTO_TRANSICION_INVALIDA:
    "Ese cambio de estado de conciliación no está permitido. Regresa el movimiento a Pendiente primero.",
  LC_LIQUIDACION_TRANSICION_INVALIDA:
    "Ese cambio de estado de la liquidación no está permitido.",
  LC_LIQUIDACION_CANCELADA_INMUTABLE:
    "Una liquidación cancelada ya no se puede modificar. Genera una liquidación nueva.",
  LC_COMISION_LIQUIDADA:
    "Ese embarque ya tiene comisiones liquidadas: no se puede cambiar la vendedora.",
  LC_COMISION_DELETE_PROHIBIDO:
    "Las comisiones y liquidaciones no se borran: usa la cancelación oficial para dejar rastro.",
  LC_SIN_TC_DOF:
    "No hay tipo de cambio DOF publicado para esa fecha y moneda. Captura o actualiza el tipo de cambio antes de continuar.",
  LC_CUENTA_CON_MOVIMIENTOS:
    "Esa cuenta bancaria tiene movimientos registrados: no se puede eliminar. Desactívala en su lugar.",
  LC_MOVIMIENTO_AJUSTE_NO_MONETARIO:
    "Un ajuste no monetario no puede generar ni vincular movimientos bancarios, ni incorporarse a un lote de pagos.",
  LC_PAGO_CLASIFICACION_INMUTABLE:
    "No se puede cambiar la clasificación monetaria de un pago existente.",
};
