/** Mismas indicaciones en el editor de estados y en el traductor de errores de la aplicación. */
export const MENSAJES_COTEJO_PDF = {
  LC_PDF_COTEJO: "El cotejo cambió. Vuelve a abrir el PDF y confirma la versión actual.",
  LC_PDF_FUENTE: "No se pudo comprobar la lectura automática. Actualiza y reintenta la lectura.",
  LC_PDF_ORIGINAL: "No se pudo verificar el PDF original. Solicita una revisión antes de continuar.",
  LC_PDF_EXCEPCION: "Para aceptar una excepción, confirma la revisión y explica el motivo en una línea de 8 a 300 caracteres.",
};

/** Mensajes de la sincronización contable con LibrePaq. */
export const LC_CODE_MESSAGES_LIBREPAQ: Record<string, string> = {
  ...MENSAJES_COTEJO_PDF,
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
  LC_BANCO_CUENTA_MONEDA: "La cuenta y la moneda deben coincidir con el estado bancario.",
  LC_BANCO_HISTORICA: "Conserva el soporte en LibreCarga y revisa el movimiento histórico en LibrePaq.",
  LC_BANCO_TC: "Verifica el tipo de cambio y el importe en la moneda de la cuenta.",
  LC_BANCO_TRASPASO: "Revisa las dos cuentas, el sentido y los importes del traspaso.",
  LC_INVOICE_DATOS: "Revisa los datos del proveedor extranjero, el país, la referencia y el soporte.",
  LC_INVOICE_VERSION: "La factura cambió. Actualiza el detalle antes de guardar.",
  LC_PDF_APLICADO: "El estado ya tiene movimientos vinculados. Revisa las aplicaciones antes de corregirlo.",
  LC_PDF_ARCHIVO: "Comprueba que el original sea un PDF válido, legible y de la cuenta seleccionada.",
  LC_PDF_CERRADO: "El periodo está cerrado. Consulta al responsable contable antes de corregir el estado.",
  LC_PDF_CUENTA: "Confirma la cuenta, la moneda y la empresa del estado de cuenta.",
  LC_PDF_DUPLICADO: "Este documento ya existe. Abre el original y consulta su estado.",
  LC_PDF_LECTURA: "Revisa la lectura, los movimientos, los totales y las páginas contra el PDF original.",
  LC_PDF_MOTIVO: "Explica el motivo del retiro en una sola línea de 8 a 300 caracteres.",
  LC_PDF_ORIGINAL_CHANGED: "El soporte de la factura cambió. Revisa el documento original antes de reintentar el envío.",
  LC_PDF_PERIODO: "Confirma las fechas del estado y el mes que vas a revisar.",
  LC_PDF_VERSION: "Hay una versión más reciente. Actualiza y compara antes de continuar.",
  LC_PDF_VINCULO: "Comprueba el vínculo con el despacho y la empresa seleccionada.",
  LC_SERVICIO_CAMBIO: "La terminación del servicio cambió. Consulta la última versión y revisa el soporte.",
  LC_SERVICIO_DATOS: "Verifica la fecha efectiva, el servicio contratado y el motivo del registro.",
  LC_SERVICIO_ESTADO: "Abre un embarque confirmado y vigente para documentar el servicio.",
  LC_SERVICIO_MES: "Selecciona un periodo válido para revisar la terminación de los servicios.",
  LC_SERVICIO_PERMISO: "Verifica la empresa activa y tu permiso para consultar o registrar la terminación.",
  LC_SERVICIO_SOPORTE: "Selecciona un documento vigente del mismo embarque como evidencia.",
  LC_SUSPENDED: "La conexión está suspendida. Pide al administrador que revise el vínculo con el despacho.",
  LC_BANK_UPGRADE: "El despacho debe actualizar LibrePaq para recibir estados bancarios. Conserva el original.",
  LC_COST_UPGRADE: "Pide al despacho que actualice LibrePaq para recibir el desglose del costo.",
};
