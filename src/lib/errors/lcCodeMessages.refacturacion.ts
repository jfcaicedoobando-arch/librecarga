/** Guardas de sustitución que también pueden llegar como SQLSTATE 23514. */
export const LC_CODE_MESSAGES_SUSTITUCION: Record<string, string> = {
  LC_PAGO_FACTURA_EN_SUSTITUCION:
    "Hay una sustitución en curso. Revisa cuál es la factura vigente antes de registrar el cobro.",
  LC_FAC_SUSTITUCION_CON_PAGOS:
    "Esta factura ya tiene cobros. Usa la refacturación para revisar y reasignar los pagos.",
  LC_SUSTITUCION_PROFORMA_NO_VIGENTE:
    "La proforma ya no está vinculada a esta factura. Actualiza el detalle y revisa sus facturas.",
  LC_SUSTITUCION_CIERRE_INCOMPATIBLE:
    "La cancelación ya se cerró con otra referencia. Actualiza el detalle para ver el resultado.",
  LC_SUSTITUCION_CFDI_NO_VIGENTE:
    "Revisa que la factura sustituta esté timbrada, vigente y vinculada a la original antes de continuar.",
};

/**
 * Mensajes amigables de los códigos `LC_REFACT_*` del caso de refacturación
 * a otro receptor (cancelación de REP, nueva factura y reasignación de pago).
 */
export const LC_CODE_MESSAGES_REFACTURACION: Record<string, string> = {
  LC_REFACT_ABONO_PENDIENTE:
    "Revisa el depósito en Tesorería. Para trasladar el cobro se necesita un abono vigente y conciliado.",
  LC_REFACT_CASO_INCONSISTENTE:
    "Revisa las facturas del caso abierto antes de cerrar la refacturación.",
  LC_REFACT_LOTE_INVALIDO:
    "Revisa el lote de cobro en Tesorería antes de trasladar el pago.",
  LC_REFACT_FORBIDDEN:
    "Sólo un administrador de la organización o el contador puede operar casos de refacturación.",
  LC_REFACT_RUTA: "La ruta fiscal debe ser 01 (sustitución) o 02 (factura nueva sin relación).",
  LC_REFACT_FACTURA_NO_ENCONTRADA: "La factura del caso ya no existe.",
  LC_REFACT_FACTURA_NO_TIMBRADA:
    "La factura debe estar timbrada y vigente para continuar con la refacturación.",
  LC_REFACT_FACTURA_NO_VIVA:
    "La factura ya está cancelada, sustituida o sigue en borrador: no se puede refacturar.",
  LC_REFACT_FACTURA_OTRA_ORG: "La factura pertenece a otra organización.",
  LC_REFACT_CLIENTE_DESTINO: "El cliente que debe recibir la factura no existe en esta organización.",
  LC_REFACT_MISMO_CLIENTE: "El nuevo receptor es el mismo cliente de la factura original.",
  LC_REFACT_CASO_ABIERTO: "Ya existe un caso de refacturación abierto para esta factura.",
  LC_REFACT_CASO_NO_ENCONTRADO: "El caso de refacturación ya no existe.",
  LC_REFACT_PASO: "El paso del asistente está fuera de rango.",
  LC_REFACT_PAGO_NO_ENCONTRADO: "El pago que se quiere mover ya no existe o fue dado de baja.",
  LC_REFACT_REP_VIVO:
    "Cancela el complemento de pago (REP) antes de mover el pago a la nueva factura.",
  LC_REFACT_SOBREPAGO: "El pago excede el saldo de la factura destino.",
  // Refuerzo fiscal.
  LC_REFACT_RECEPTOR_INCOMPLETO:
    "Al nuevo receptor le faltan datos fiscales (razón social, régimen fiscal o código postal).",
  LC_REFACT_RFC_INVALIDO:
    "El RFC no tiene formato válido del SAT (12 o 13 caracteres) o es un RFC genérico.",
  LC_REFACT_MONEDA:
    "La moneda del pago no coincide con la moneda de la factura destino.",
  LC_REFACT_MONEDA_INCONSISTENTE:
    "La moneda del pago o de la nueva factura no coincide con la factura original.",
  LC_REFACT_IMPUESTOS_INCONSISTENTES:
    "Los impuestos trasladados, las retenciones o las claves del SAT no coinciden con la factura original.",
  LC_REFACT_TOTAL_INCONSISTENTE:
    "El subtotal o el total de la nueva factura no coincide con la factura original.",
  LC_REFACT_TC_REQUERIDO: "Captura el tipo de cambio: la operación no está en pesos.",
  LC_REFACT_SUSTITUCION_FALTANTE:
    "La ruta de sustitución requiere relacionar la nueva factura con el CFDI original.",
  LC_REFACT_SIN_FACTURA_NUEVA: "Todavía no se ha generado la nueva factura del caso.",
  LC_REFACT_NUEVA_NO_TIMBRADA:
    "La nueva factura aún está en borrador o cancelada: tímbrala antes de continuar.",
  LC_REFACT_REP_EN_VERIFICACION:
    "La cancelación del complemento de pago (REP) está en verificación con el SAT: puedes continuar mientras responde.",
  LC_REFACT_ORIGINAL_EN_VERIFICACION:
    "La cancelación del CFDI original está en verificación con el SAT: puedes continuar mientras responde.",
  LC_REFACT_ORIGINAL_CANCELACION_RECHAZADA:
    "El SAT no aceptó (o dejó expirar) la cancelación del CFDI original: vuelve a solicitarla.",
  LC_REFACT_ORIGINAL_YA_CANCELADA:
    "La factura original ya está cancelada o sustituida: esta etapa ya quedó cubierta.",
  LC_REFACT_ORDENANTE_REQUERIDO:
    "Captura el nombre de la empresa desde la que se recibió el depósito.",
  LC_REFACT_CIERRE_INCONSISTENTE:
    "No se puede cerrar el caso: revisa que la nueva factura esté timbrada, que el pago esté aplicado a ella y que el movimiento bancario quedó conciliado.",
  // Refacturar proforma (copia en Borrador tras cancelar la factura).
  LC_REFACTURAR_PROFORMA_CANCELADA: "Esta proforma ya está cancelada. Abre la proforma nueva que se generó.",
  LC_REFACTURAR_CONSOLIDADA: "Las proformas consolidadas no se pueden refacturar desde aquí.",
  LC_REFACTURAR_SIN_FACTURA_CANCELADA:
    "Sólo se puede refacturar una proforma cuya factura ya fue cancelada o sustituida.",
  LC_REFACTURAR_SIN_CONCEPTOS: "La proforma no tiene conceptos para copiar.",
  LC_COMERCIAL_AJENO: "El comercial elegido no pertenece a esta organización. Elige otro de la lista.",
};
