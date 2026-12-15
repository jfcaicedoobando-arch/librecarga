/** Mensajes `LC_*` de facturación, pagos y movimientos financieros. */
export const LC_CODE_MESSAGES_FINANCIERO: Record<string, string> = {
  LC_CUTOFF_MISMATCH: "Elige el mismo corte o una fecha anterior.",
  LC_ISR_AMBIENTE_INVALIDO: "Selecciona el ambiente de la conexión de Facturapi.",
  LC_ISR_IMPORTES_INVALIDOS: "Revisa cantidad y precio: usa importes válidos con máximo seis decimales.",
  LC_ISR_SIN_PERMISO: "No tienes permiso para evaluar impuestos de esta organización.",
  LC_ISR_REVISION_REQUERIDA: "Revisa la evaluación fiscal y vuelve a autorizar el documento antes de continuar.",
  LC_ISR_REVISION_SIN_PERMISO: "Pide a Administración o Contabilidad que autorice la revisión fiscal del embarque.",
  LC_ISR_EMBARQUE_CON_DOCUMENTOS: "El embarque tiene ventas vinculadas a documentos. Revisa esos documentos antes de cambiar el cliente o los importes.",
  LC_ISR_NO_DESACTIVAR: "No se puede eliminar la evaluación fiscal del documento.",
  LC_ISR_EVALUACION_REQUERIDA: "Solicita una evaluación fiscal antes de guardar retenciones en este concepto.",
  LC_ISR_FLUJO_NO_HABILITADO: "Este borrador contiene una evaluación fiscal. Su envío y conversión estarán disponibles al completar el flujo fiscal.",
  LC_ISR_PADRE_INVALIDO: "El concepto no corresponde a un borrador válido de esta organización.",
  LC_ISR_LINAJE_INVALIDO: "Los conceptos deben coincidir con la cotización aprobada. Recarga y revisa los importes.",
  LC_ISR_RETENCION_NO_SOPORTADA: "La retención de IVA en este documento comercial requiere revisión contable.",
  // Perfil fiscal del emisor: contexto, versión y confirmación explícita.
  LC_PERFIL_FISCAL_AMBIENTE_INVALIDO:
    "Selecciona un ambiente válido de Facturapi: sandbox o producción.",
  LC_PERFIL_FISCAL_CONFIG_CAMBIO:
    "La conexión de Facturapi cambió. Recarga y sincroniza nuevamente los datos fiscales.",
  LC_PERFIL_FISCAL_DATOS_INVALIDOS:
    "Los datos fiscales recibidos no son válidos. Revisa la conexión y sincroniza nuevamente.",
  LC_PERFIL_FISCAL_FECHA_FUTURA:
    "La fecha de vigencia no puede ser futura.",
  LC_PERFIL_FISCAL_REQUIERE_REVISION:
    "Corrige las diferencias fiscales antes de confirmar el perfil del emisor.",
  LC_PERFIL_FISCAL_SIN_PERMISO:
    "No tienes permiso para administrar el perfil fiscal de la organización seleccionada.",
  LC_PERFIL_FISCAL_VERSION_CAMBIO:
    "El perfil fiscal cambió. Recarga y revisa la última versión antes de confirmar.",
  // ── Rentabilidad · acceso a información financiera ─────────────────────
  LC_PROFIT_ROLE_REQUIRED:
    "No tienes permisos para consultar Rentabilidad. Contacta a un administrador si necesitas acceso.",
  LC_PROFIT_ORG_REQUIRED:
    "La empresa seleccionada no está activa. Selecciona una empresa activa para consultar Rentabilidad.",
  LC_PROFIT_MEMBERSHIP_REQUIRED:
    "No se pudo validar tu acceso a la empresa seleccionada. Contacta a un administrador para revisar tu membresía y el estado de la empresa.",

  // ── Ola 3 · cierre de periodo e inmutabilidad fiscal ───────────────────
  LC_PERIODO_CERRADO:
    "El periodo contable ya está cerrado en esa fecha. Usa una fecha posterior al cierre " +
    "o pide a administración que reabra el periodo en Configuración → Facturación.",
  LC_PERIODO_CERRADO_CAMPO:
    "Ese registro pertenece a un periodo contable ya cerrado; sólo pueden cambiar campos " +
    "calculados por el sistema (estado, timbrado, conciliación). Pide a administración que " +
    "reabra el periodo si necesitas corregirlo.",
  LC_CIERRE_MOTIVO_REQUERIDO:
    "Para reabrir o retroceder el cierre de periodo debes capturar un motivo (mínimo 10 caracteres).",
  LC_UUID_FISCAL_INMUTABLE:
    "La factura ya tiene folio fiscal (UUID) asignado y no puede cambiarse.",
  LC_CONCEPTO_PROFORMADO:
    "El concepto ya está incluido en una proforma. Elimina o recrea la proforma pendiente antes de " +
    "cambiar descripción, cantidad, precio, moneda, total o IVA. Si ya se facturó, usa el flujo " +
    "fiscal correspondiente (nota de crédito o refacturación).",
  LC_COSTO_VINCULADO_CXP:
    "Este costo ya está vinculado a una factura de proveedor vigente: no puede cambiar de monto, " +
    "moneda ni proveedor. Desvincula o corrige primero esa factura de proveedor.",
  LC_PROFORMA_VINCULO_CAMBIO:
    "La proforma cambió de embarque mientras guardabas. Actualiza la pantalla y vuelve a intentar la operación.",
  LC_PROFORMA_EMBARQUE_AJENO:
    "Todas las proformas a consolidar deben pertenecer al mismo embarque.",
  // ── Facturas cliente (CxC) ─────────────────────────────────────────────
  LC_FACTURA_NO_ENCONTRADA: "La factura no existe o fue eliminada.",
  LC_FAC_ESTADO_CALCULADO:
    "El estado de la factura se calcula automáticamente y no puede modificarse manualmente.",
  LC_FAC_REAPERTURA: "No es posible reabrir una factura ya cerrada.",
  LC_FAC_CANCEL_CON_PAGOS:
    "No se puede cancelar una factura que tiene pagos aplicados. Reversa los pagos primero.",
  LC_CERRAR_FACTURA_SIN_ROL: "No tienes permisos para cerrar facturas.",
  LC_SUSTITUCION_CICLO:
    "La sustitución generaría un ciclo entre facturas. Revisa las relaciones.",

  // ── Notas de crédito (cliente) ─────────────────────────────────────────
  LC_NC_INMUTABLE: "La nota de crédito ya fue emitida y no puede modificarse.",
  LC_NC_EXCEDE_SALDO:
    "El monto de la nota de crédito excede el saldo disponible de la factura.",
  // Ronda v3 · F5 — tope de saldo en notas de crédito de proveedor.
  LC_NC_PROV_EXCEDE_SALDO:
    "La nota de crédito excede el saldo disponible de la factura de proveedor.",
  LC_NC_PROV_TC_REQUERIDO:
    "No se pudo convertir la nota de crédito a la moneda de la factura; captura el tipo de cambio.",

  // ── Facturas de proveedor (CxP) ────────────────────────────────────────
  LC_FACTURA_PROVEEDOR_NOT_FOUND: "La factura de proveedor no existe.",
  LC_FACTURA_PROV_NO_ENCONTRADA: "La factura de proveedor no existe o fue eliminada.",
  LC_EMBARQUE_AJENO:
    "El expediente indicado no pertenece a esta organización o fue eliminado.",
  LC_FACTURA_PROVEEDOR_NO_ENCONTRADA: "La factura de proveedor no existe o fue eliminada.",
  LC_CXP_FACTURA_NO_EXISTE: "La factura de proveedor no existe.",
  LC_CXP_CAPTURA_VINCULADA_INVALIDA:
    "No se pudo vincular la factura: revisa que cada costo tenga un importe positivo y vuelve a intentar.",
  LC_CXP_EMBARQUE_NO_EXISTE: "El embarque vinculado no existe.",
  LC_CXP_EMBARQUE_ORG_MISMATCH: "El embarque pertenece a otra organización.",
  LC_CXP_EMBARQUE_CANCELADO:
    "No puedes vincular una factura de proveedor a un embarque cancelado.",
  LC_CXP_SIN_CONCEPTOS: "Captura al menos un concepto antes de aprobar la factura.",
  LC_CXP_DESCUADRE:
    "Los conceptos capturados no suman el subtotal de la factura. Revisa el precio " +
    "unitario (captúralo con los decimales del CFDI) y las cantidades, o elimina las " +
    "partidas que no correspondan.",

  LC_CXP_PAGADA_INMUTABLE:
    "La factura ya está pagada. Reversa los pagos antes de modificarla.",
  LC_CXP_MONEDA_CON_APLICACIONES:
    "La moneda no puede cambiar mientras existan pagos, notas de crédito o anticipos aplicados. Usa el flujo autorizado de reverso antes de corregirla.",
  LC_CXP_REAPERTURA: "No se puede reabrir una factura de proveedor cerrada.",
  LC_CXP_CANCEL_DIRECTA:
    "No se permite cancelar directamente; usa la opción de eliminar/reversar según corresponda.",
  LC_CXP_UUID_NO_VERIFICADO:
    "El UUID del CFDI aún no ha sido verificado con el SAT. Intenta más tarde.",
  LC_CXP_NO_EXISTE: "La factura de proveedor no existe o fue eliminada.",
  LC_CXP_RECHAZO_CON_PAGOS:
    "Esta factura ya tiene pagos aplicados. Anula o reversa los pagos antes de rechazarla.",
  LC_CXP_IVA_IMPLAUSIBLE:
    "El IVA capturado es mayor al 16% de la base subtotal + IEPS. Corrige el IVA de la factura antes de aprobarla.",
  LC_CONCEPTOS_IMPUESTOS:
    "Revisa el IVA y el IEPS globales sin desglose: deben ser importes válidos, no negativos.",
  LC_AJUSTE_DESPROPORCIONADO:
    "El ajuste no puede exceder el total de la factura. Revisa la moneda del costo vinculado.",
  LC_CXP_VINCULO_MONEDA:
    "Esta vinculación entre monedas todavía no está disponible. Sólo se admiten la misma moneda o MXN/USD. " +
    "Conserva las monedas reales del documento y del costo; desmarca este vínculo para continuar sin asociarlo.",
  LC_CXP_VINCULO_TC_REQUERIDO:
    "La factura y el costo del expediente están en monedas distintas y la factura no tiene " +
    "tipo de cambio. Captura el tipo de cambio de la factura antes de vincularlos.",
  LC_CXP_VINCULO_PROVEEDOR:
    "El costo del expediente pertenece a otro proveedor. Elige un costo del mismo proveedor de la factura.",
  LC_CXP_VINCULO_ORG:
    "La factura y el costo del expediente pertenecen a organizaciones distintas.",
  LC_CXP_VINCULO_COSTO_INEXISTENTE:
    "El costo del expediente ya no existe o fue eliminado. Actualiza la pantalla y vuelve a vincular.",
  LC_CXP_VINCULO_SOBREASIGNADO:
    "El costo del expediente ya está cubierto por otras facturas y el monto vinculado lo excede. " +
    "Ajusta el monto o revisa las facturas ya vinculadas a ese costo.",

  LC_CXP_TOTAL_NEGATIVO: "El total de la factura de proveedor no puede ser negativo.",
  LC_CXP_TOTAL_MENOR_PAGADO:
    "El total no puede quedar por debajo de lo ya pagado. Cancela o ajusta los pagos primero.",
  LC_EERR_FUENTE_INVALIDA:
    "La fuente del Estado de Resultados debe ser 'facturas' o 'embarques'.",

  // ── NC de proveedor ────────────────────────────────────────────────────
  LC_NC_PROV_ESTADO_TERMINAL: "La nota de crédito ya está en un estado final.",
  LC_NC_PROV_INSERT_ESTADO_INVALIDO:
    "El estado inicial de la nota de crédito no es válido.",
  LC_NC_PROV_TRANSICION_INVALIDA:
    "La nota de crédito no puede pasar a ese estado desde el actual.",

  LC_FACTURA_SIN_TC_DOF:
    "No hay tipo de cambio DOF publicado para esa moneda y fecha. Captúralo antes de generar la factura.",
  LC_FACTURA_TC_DOF_OBSOLETO:
    "El tipo de cambio DOF más reciente está demasiado atrasado para esta fecha. Sincroniza o captura el tipo de cambio del día antes de facturar.",
  LC_IVA_TASA_NO_SOPORTADA:
    "Un concepto tiene una tasa de IVA distinta de 0%, 8% o 16%. Corrígela antes de facturar.",

  LC_CXP_TC_REQUERIDO:
    "Falta el tipo de cambio DOF de la factura en moneda extranjera. Captúralo antes de aprobarla.",
  LC_NC_PROV_MONEDA_NO_CONVERTIBLE:
    "No se puede aplicar una nota de crédito en esa moneda a esta factura. Usa la misma moneda o MXN.",
  LC_CONCEPTOS_AJENOS:
    "Algunos conceptos no pertenecen a este embarque o cliente, o fueron eliminados. Vuelve a seleccionarlos.",
  LC_PROFORMA_EMBARQUE_INVALIDO:
    "El embarque de la proforma no es válido o no pertenece a tu organización.",
  LC_PROFORMA_IVA_PENDIENTE:
    "Falta definir el tratamiento de IVA de un concepto. Corrígelo en Editar embarque → Conceptos de venta antes de generar la proforma.",
  LC_PROFORMA_IVA_INCOHERENTE:
    "El tratamiento de IVA no coincide con la tasa o el indicador del concepto. Corrígelo en Editar embarque → Conceptos de venta antes de continuar.",
  LC_PROFORMA_IVA_OVERRIDE:
    "El IVA de la proforma debe conservar el tratamiento fiscal del concepto. Recarga la pantalla; si necesitas cambiarlo, hazlo en Editar embarque → Conceptos de venta.",
  LC_MONEDA_VENTA_NO_SOPORTADA:
    "Los conceptos de venta sólo se pueden facturar en MXN o USD. Cambia la moneda de los conceptos antes de continuar.",
  LC_VENTA_EUR_NO_SOPORTADA:
    "La venta sólo se registra en MXN o USD. Captura el concepto en pesos o dólares.",

  LC_TC_FUERA_DE_BANDA:
    "El tipo de cambio está fuera de la banda razonable (5 a 40 pesos por divisa), normalmente por un error de captura. Corrígelo con el valor del DOF del día.",

  LC_FOLIO_NO_REGRESIVO:
    "El folio de la serie no puede retroceder: ya se emitieron facturas con folios mayores.",
  LC_SERIE_INMUTABLE:
    "La serie ya tiene facturas emitidas: no se puede cambiar su prefijo ni su folio inicial.",
  LC_BACKFILL_SIN_MONTO_CONFIABLE:
    "No se puede completar el histórico porque el monto original no es confiable. Captura el importe manualmente.",

  LC_OVERRIDE_FUERA_DE_SELECCION:
    "Un ajuste de IVA apunta a un concepto que no está en esta proforma. Recarga la pantalla y vuelve a seleccionar los conceptos.",
  LC_PROFORMA_REQUIERE_ACEPTACION:
    "Sólo se pueden facturar proformas aceptadas por el cliente. Registra la aceptación antes de convertirla a factura.",

  // C25 (v13.823.380) — candados de fusión de proformas.
  LC_PROFORMA_FUENTE_CONSOLIDADA:
    "Esta proforma ya se consolidó en otra: sus conceptos se pasaron a la proforma consolidada. Factura la consolidada, no sus fuentes.",
  LC_PROFORMA_MEZCLA_CONSOLIDADA:
    "No puedes fusionar una proforma consolidada con proformas individuales. Convierte cada tipo por separado.",
  LC_PROFORMA_DIAS_CREDITO_DISTINTOS:
    "Las proformas seleccionadas tienen plazos de crédito distintos. Iguala el plazo o indica el plazo de la factura antes de fusionarlas.",
  LC_SEGURO_COBERTURA_INCOMPLETA:
    "La factura no acredita cobertura completa de la prima. Revisa la base atribuida al embarque y la valuación antes de vincular o restaurar la póliza.",
};
