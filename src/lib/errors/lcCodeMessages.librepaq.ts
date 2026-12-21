/** Mensajes de la sincronización contable con LibrePaq. */
export const LC_CODE_MESSAGES_LIBREPAQ: Record<string, string> = {
  LC_ACK_INVALID:
    "No se pudo validar el acuse de LibrePaq. Consulta el historial antes de reintentar el envío.",
  LC_DELIVERY_FAILED:
    "Hay movimientos que no se pudieron enviar a LibrePaq. Revisa los errores en Movimientos.",
  LC_EXCEPTION_CLOSED:
    "El movimiento se resolvió o fue sustituido. Actualiza la lista de excepciones.",
  LC_EXCEPTION_INVALID:
    "Revisa los datos de la excepción y vuelve a intentarlo.",
  LC_EXCEPTION_OWNER:
    "Selecciona un responsable autorizado para este caso.",
  LC_EXCEPTION_STALE:
    "El caso cambió. Consulta el estado actual antes de continuar.",
  LC_INVALID_SOURCE:
    "Selecciona una factura o un expediente válido para consultar su estado en LibrePaq.",
  LC_RFC_CHANGED:
    "El RFC ya no coincide con el del vínculo. Verifica los datos fiscales en ambos sistemas.",
  LC_SOURCE_OR_NETWORK:
    "No se pudo leer o enviar el movimiento. Revisa el registro de origen y la conexión antes de reintentar.",
  LC_STATUS_INVALID:
    "No se pudo verificar el estado de la integración con LibrePaq. Actualiza el panel e inténtalo de nuevo.",
  LC_UNAVAILABLE:
    "No se pudo establecer comunicación con LibrePaq. Vuelve a intentarlo en unos minutos.",
};
