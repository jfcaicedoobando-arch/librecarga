/**
 * Mensajes `LC_*` del dominio de traspasos bancarios entre cuentas propias.
 *
 * Se consume desde `lcCodeMessages.ts` (índice).
 */
export const LC_CODE_MESSAGES_TRASPASOS: Record<string, string> = {
  LC_FX_ACCESO:
    "No se pudo acceder al traspaso. Verifica la empresa seleccionada, tus permisos y los estados de cuenta vigentes.",
  LC_FX_AMBIGUA:
    "Hay más de una coincidencia o faltan datos para identificar el par. Compara las fechas, referencias e importes en ambas cuentas.",
  LC_FX_CONTRATO_MCP:
    "La versión de la integración MCP es incompatible con los traspasos históricos. Solicita una revisión técnica.",
  LC_FX_DATOS:
    "Revisa las cuentas, las fechas y los movimientos seleccionados. Para registrar o revertir el traspaso, escribe un motivo de 20 a 400 caracteres.",
  LC_FX_EXISTENTE:
    "Ya existe un registro que podría corresponder a este traspaso. Revisa ambos auxiliares para evitar duplicarlo.",
  LC_FX_PERIODO:
    "Verifica que la fecha sea anterior a hoy, que ambas cuentas estén abiertas en esa fecha, que el periodo siga abierto y que la sincronización esté en pausa.",
  LC_FX_REVISAR:
    "Los datos cambiaron. Vuelve a consultar el traspaso en Tesorería. Revisa el estado del cargo y del abono antes de continuar.",

  LC_TRASPASO_COMISION_INVALIDA:
    "La comisión del traspaso no es válida. Debe ser mayor o igual a cero.",
  LC_TRASPASO_CUENTA_INACTIVA: "La cuenta bancaria seleccionada está inactiva.",
  LC_TRASPASO_CUENTA_INEXISTENTE:
    "Una de las cuentas bancarias no existe o fue eliminada.",
  LC_TRASPASO_INEXISTENTE: "El traspaso no existe o fue eliminado.",
  LC_TRASPASO_MISMA_CUENTA:
    "No puedes trasladar fondos a la misma cuenta de origen.",
  LC_TRASPASO_MONTO_INVALIDO: "El monto del traspaso no es válido.",
  LC_TRASPASO_ORG_DISTINTA:
    "Ambas cuentas deben pertenecer a la misma organización.",
  LC_TRASPASO_TC_REQUERIDO:
    "Captura el tipo de cambio del día para traspasar entre cuentas de distinta moneda.",
  LC_TRASPASO_YA_CANCELADO: "El traspaso ya está cancelado.",

  LC_TRASPASO_SALDO_INSUFICIENTE:
    "El saldo de la cuenta de origen no alcanza para el traspaso más la comisión. Baja el monto o registra primero los depósitos pendientes.",
  LC_TRASPASO_FECHA_ANTERIOR_CORTE:
    "La fecha del traspaso es anterior al último corte bancario conciliado de la cuenta. Usa una fecha posterior al corte.",

  // D3 (v13.823.382): candado de fecha de negocio (America/Mexico_City).
  LC_TRASPASO_FECHA_REQUERIDA: "Captura la fecha del traspaso.",
  LC_TRASPASO_FECHA_FUTURA:
    "La fecha del traspaso no puede ser posterior a hoy. Usa la fecha en que el banco realizó el movimiento.",
};
