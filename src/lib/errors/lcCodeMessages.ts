/**
 * Catálogo de mensajes amigables para códigos `LC_*` emitidos por Supabase.
 * Índice que compone los catálogos por dominio (Power-of-10: ≤200 líneas).
 *
 * Añade nuevas entradas en `lcCodeMessages.operativo.ts`,
 * `lcCodeMessages.financiero.ts`, `lcCodeMessages.tesoreria.ts`, `lcCodeMessages.cobranza.ts` o
 * `lcCodeMessages.traspasos.ts` según corresponda.
 */
import { LC_CODE_MESSAGES_OPERATIVO } from "./lcCodeMessages.operativo";
import { LC_CODE_MESSAGES_FINANCIERO } from "./lcCodeMessages.financiero";
import { LC_CODE_MESSAGES_LIBREPAQ } from "./lcCodeMessages.librepaq";
import { LC_CODE_MESSAGES_PAGOS } from "./lcCodeMessages.pagos";
import { LC_CODE_MESSAGES_TESORERIA } from "./lcCodeMessages.tesoreria";
import { LC_CODE_MESSAGES_COBRANZA } from "./lcCodeMessages.cobranza";
import { LC_CODE_MESSAGES_TRASPASOS } from "./lcCodeMessages.traspasos";
import { LC_CODE_MESSAGES_REFACTURACION, LC_CODE_MESSAGES_SUSTITUCION } from "./lcCodeMessages.refacturacion";
import { LC_CODE_MESSAGES_CRM } from "./lcCodeMessages.crm";
import { LC_CODE_MESSAGES_CRM_EMPRESAS } from "./lcCodeMessages.crmEmpresas";
import { LC_CODE_MESSAGES_PORTAL } from "./lcCodeMessages.portal";
import { LC_CODE_MESSAGES_CLIENTES } from "./lcCodeMessages.clientes";
import { LC_CODE_MESSAGES_FLUJO_COTIZACION } from "./lcCodeMessages.flujoCotizacion";

export const LC_CODE_MESSAGES: Record<string, string> = {
  ...LC_CODE_MESSAGES_OPERATIVO,
  ...LC_CODE_MESSAGES_FINANCIERO,
  ...LC_CODE_MESSAGES_LIBREPAQ,
  ...LC_CODE_MESSAGES_PAGOS,
  ...LC_CODE_MESSAGES_TESORERIA,
  ...LC_CODE_MESSAGES_COBRANZA,
  ...LC_CODE_MESSAGES_TRASPASOS,
  ...LC_CODE_MESSAGES_REFACTURACION,
  ...LC_CODE_MESSAGES_SUSTITUCION,
  ...LC_CODE_MESSAGES_CRM,
  ...LC_CODE_MESSAGES_CRM_EMPRESAS,
  ...LC_CODE_MESSAGES_CLIENTES,
  ...LC_CODE_MESSAGES_PORTAL,
  ...LC_CODE_MESSAGES_FLUJO_COTIZACION,
  LC_SEED_DEMO_CONSERVACION_PENDIENTE:
    "La demo no está disponible en esta versión. Puedes contactarnos para conocer Libre Carga.",
  LC_PROFORMA_CANCELADA:
    "Esta proforma está cancelada. Crea una nueva proforma para continuar; el histórico se conserva.",
  LC_ISR_PROFORMA_REVISION:
    "Revisa el perfil fiscal y los conceptos seleccionados en el embarque antes de generar la proforma.",
  LC_ISR_CONSOLIDACION_INCOMPATIBLE:
    "Revisa que las proformas fiscales correspondan al mismo embarque, cliente y perfil fiscal vigente.",
  LC_ISR_CONSOLIDACION_APROBACION:
    "Actualiza el detalle de la proforma y revisa los importes antes de aprobar el ajuste.",
  LC_ISR_CONVERSION_REVISION:
    "Revisa el perfil fiscal, el RFC del receptor y los importes aprobados antes de convertir la proforma.",
  LC_ISR_CONVERSION_REQUIERE_CONSOLIDAR:
    "Consolida las proformas fiscales compatibles y obtén su aprobación antes de crear un borrador conjunto.",
  LC_ISR_TIMBRADO_PENDIENTE:
    "Consulta el estado del timbrado desde el detalle de la factura antes de continuar.",
  LC_ISR_FACTURA_REVISION:
    "Revisa el perfil fiscal del emisor, el RFC del receptor y los impuestos de la factura.",
  LC_ISR_NC_INMUTABLE:
    "La nota tiene un timbrado en curso o ya emitido. Consulta su estado desde la factura original.",
  LC_ISR_NC_IMPUESTOS_ORIGEN:
    "Usa el tratamiento de IVA y las retenciones del renglón de la factura que estás acreditando.",
  LC_ISR_NC_TOTAL:
    "Los impuestos y el total de la nota deben coincidir con el cálculo aprobado para sus renglones.",
  LC_ISR_NC_FACTURA:
    "Revisa que la factura esté timbrada y disponible para recibir la nota de crédito.",
  LC_ISR_NC_TIMBRADO_PROTEGIDO:
    "La nota de crédito requiere confirmar su intento de timbrado desde la factura original.",
  LC_ISR_PAGO_NC_RESERVADA:
    "Una nota de crédito pendiente de timbrado tiene reservada parte del saldo fiscal. Consulta el intento antes de registrar este cobro.",
  LC_ISR_REP_PROTEGIDO:
    "El complemento requiere confirmar su intento de timbrado con el XML de Facturapi.",
  LC_ISR_REP_CONTEXTO:
    "Revisa el emisor, el saldo y las parcialidades anteriores antes de timbrar el complemento de pago.",
  LC_ISR_SUSTITUCION_RECEPTOR:
    "Si cambió el RFC del receptor, usa la ruta 02 de refacturación para generar la factura nueva.",
  LC_ISR_INTENTO_ACTIVO:
    "La factura tiene un intento de timbrado en curso. Consulta el resultado antes de iniciar otro.",
  LC_ISR_INTENTO_NO_VIGENTE:
    "El intento de timbrado cambió. Actualiza el documento y consulta su estado.",
  LC_ISR_RECHAZO_INCIERTO:
    "El timbrado sigue pendiente de confirmación. Recupera el intento antes de volver a emitir.",
  LC_ISR_RESULTADO_INVALIDO:
    "El resultado del timbrado requiere revisión. Consulta el intento desde Facturación.",
  LC_ANTICIPO_FECHA_BANCO:
    "Verifica la fecha del saldo inicial de la cuenta. El movimiento del anticipo debe ser de ese día o posterior.",
  LC_ANTICIPO_APLICACION_INCONSISTENTE:
    "No se pudo confirmar la aplicación del anticipo. Revisa el vínculo entre factura, pago y anticipo antes de continuar.",
  LC_ANTICIPO_MOVIMIENTO_INCONSISTENTE:
    "El origen de tesorería del anticipo no es consistente. Revisa el cargo original o su registro en efectivo; no generes otro cargo.",
  LC_ANTICIPO_SIN_NUEVO_CARGO:
    "Esta aplicación de anticipo usa la salida original y no admite otro cargo bancario. Revisa el movimiento del anticipo.",
  LC_PARENT_MUTATION_METADATA:
    "La actualización del recálculo y tipo de cambio no superó la verificación de integridad. Solicita una revisión técnica antes de volver a aplicarla.",
  LC_PARENT_MUTATION_PRECONDITION:
    "No se puede actualizar el recálculo y tipo de cambio porque la base difiere de la versión revisada. Solicita una revisión técnica antes de continuar.",
  LC_FACTURA_HIJOS_METADATA:
    "La actualización de la protección de facturas no superó la verificación de integridad. Solicita una revisión técnica antes de volver a aplicarla.",
  LC_FACTURA_HIJOS_PRECONDITION:
    "No se puede actualizar la protección de facturas porque la configuración de la base de datos difiere de la revisada. Solicita una revisión técnica antes de continuar.",
  LC_NC_FACTURA_NO_VIVA:
    "La factura está eliminada o no está disponible en esta empresa. No se puede crear o reactivar la nota de crédito.",
  LC_NC_EXCEDE_CONCEPTO:
    "El crédito supera el importe sin impuestos disponible para este concepto de la factura. Revisa el importe y las notas de crédito ya registradas.",
  LC_NC_LINAJE_INVALIDO:
    "Uno de los conceptos de la nota de crédito no corresponde a un concepto válido de esta factura en la empresa actual. Revisa los conceptos antes de continuar.",
  LC_NC_PROV_TC_INVALIDO:
    "El tipo de cambio debe ser un número válido mayor a cero. Captura una paridad válida o deja el campo vacío para consultar DOF.",
  LC_PAGO_ANTICIPO_NO_EDITABLE:
    "Este pago aplica un anticipo y no se puede editar directamente. Usa «Revertir aplicación de anticipo» y vuelve a aplicarlo; el cargo original se conserva.",
  LC_AJUSTE_REDUCCION_NO_EXPLICITA:
    "Una factura parcial no reduce el costo comprometido. Conserva el importe pendiente o registra un ajuste presupuestario explícito.",
  LC_NC_PROV_BASE_REQUERIDA:
    "Captura la base sin impuestos de la nota de crédito, después de descuentos. El total que reduce la deuda se captura por separado.",
  LC_NC_PROV_DESGLOSE_INMUTABLE:
    "El desglose fiscal y la valuación de esta nota de crédito ya están protegidos por su estado. No se puede modificar la base ni su tipo de cambio.",
  LC_NC_PROV_TC_INCONSISTENTE:
    "La valuación a pesos y la conversión contra la factura no coinciden. Revisa la moneda y los tipos de cambio de la nota de crédito.",
  LC_CRM_CONCEPT_SYNC_DRIFT:
    "No se puede actualizar la sincronización de cotizaciones con el CRM porque la configuración de la base de datos no coincide con la esperada. Solicita una revisión técnica antes de continuar.",
  LC_CRM_CONCEPT_SYNC_POSTCHECK:
    "La actualización de sincronización de cotizaciones con el CRM no superó la verificación de integridad. Solicita una revisión técnica antes de volver a aplicarla.",
  LC_SELECTOR148_FUNCTION_CONTRACT_DRIFT:
    "El selector de facturas no se puede activar porque su configuración cambió. Solicita una revisión técnica antes de continuar.",
  LC_SELECTOR148_INTEGRITY_NOT_READY:
    "El selector de facturas no está disponible en este momento. Vuelve a intentarlo más tarde.",
  LC_SELECTOR148_NO_DISPONIBLE:
    "El selector de facturas no está disponible en este momento. Vuelve a intentarlo más tarde.",
  LC_BITACORA_ACCION_RESERVADA:
    "Las aprobaciones y rechazos se registran automáticamente al realizar esa acción en la factura.",
  LC_TRACKING_DOCS_PENDIENTES: "Completa los documentos pendientes antes de registrar la llegada real.",
  LC_EMBARQUE_EN_USO:
    "Los vínculos financieros se están actualizando. Consulta el estado y vuelve a intentarlo.",
  LC_EMBARQUE_AISLAMIENTO_NO_SOPORTADO:
    "No se pudo completar la operación con la configuración de la conexión. Contacta al administrador para revisarla.",
  LC_H14_READER_PREFLIGHT:
    "No se puede actualizar el diagnóstico de baja porque la base de datos difiere de la versión revisada. Solicita una revisión técnica antes de continuar.",
  LC_H14_READER_POSTFLIGHT:
    "La actualización del diagnóstico de baja no superó la verificación de integridad. Solicita una revisión técnica antes de volver a aplicarla.",
  LC_CARGO_FOB_AGENTE_ORG_MISMATCH:
    "El agente seleccionado para el cargo FOB pertenece a otra organización.",
  LC_COBRO_CUENTA_INACTIVA:
    "La cuenta bancaria seleccionada está inactiva. Elige una cuenta activa.",
  LC_COBRO_LOTE_REVERTIDO:
    "Uno o más pagos del lote ya no están vigentes. Consulta el historial de cobros.",
  LC_COBRO_REVERTIDO:
    "El cobro original ya no está vigente. Revisa el historial de pagos.",
  LC_PAGO_INTENTO_REVERTIDO:
    "El pago de este intento ya fue revertido. Revisa el saldo antes de registrar otro.",
  LC_FECHA_INVALIDA:
    "Revisa la fecha capturada y vuelve a intentarlo.",
  LC_NO_ENCONTRADO:
    "El registro solicitado ya no está disponible. Actualiza la pantalla.",
  LC_PRICING_PESO_INVALIDO:
    "Captura un peso mayor a cero con separadores numéricos inequívocos.",
  LC_TARIFA_AUN_NO_VIGENTE:
    "La tarifa de la cotización todavía no inicia. Consulta su fecha de vigencia.",
  LC_COBRO_LOTE_CUENTA_INACTIVA:
    "La cuenta bancaria del cobro en lote está inactiva. Elige una cuenta activa.",
  LC_CUENTA_INACTIVA:
    "La cuenta bancaria seleccionada está inactiva. Elige una cuenta activa.",
  LC_LOTE_CUENTA_INACTIVA:
    "La cuenta bancaria del pago en lote está inactiva. Elige una cuenta activa.",
  LC_RUTA_AJENA_O_INEXISTENTE:
    "La ruta seleccionada no existe o pertenece a otra organización.",
  LC_TRASPASO_SIN_ORG:
    "No hay una organización activa para registrar el traspaso.",
  LC_TRASPASO_SIN_PERMISO:
    "Tu rol no tiene permiso para registrar traspasos entre cuentas.",
  LC_ACTIVO_REQUERIDO:
    "Indica si el elemento del catálogo debe quedar activo o inactivo en esta organización.",
  LC_ANTICIPO_CUENTA_INACTIVA:
    "La cuenta bancaria del anticipo está inactiva. Elige una cuenta activa.",
  LC_ANTICIPO_INTENTO_DISTINTO:
    "Los datos del anticipo o de su aplicación difieren del registro original. Revisa el historial antes de continuar.",
  LC_ANTICIPO_REVERTIDO:
    "El anticipo o su aplicación ya no está vigente. Revisa el historial y el saldo actualizado.",
  LC_IMPORTACION_CUENTA_INACTIVA:
    "La cuenta bancaria está inactiva. Elige una cuenta activa para la importación.",
  LC_IMPORTACION_PRECISION:
    "El importe difiere del movimiento existente. Resuelve la diferencia antes de importar.",
  LC_ORG_CAMBIO:
    "La organización activa cambió. Vuelve a seleccionarla antes de continuar.",
  LC_FACTURA_NO_CANCELADA:
    "La factura debe estar cancelada antes de poder enviarse a la papelera.",
  LC_PROFORMA_ESTADO_INVALIDO:
    "La proforma no está en un estado válido para esta operación. Actualiza la pantalla y revisa su estado.",
  LC_DEMORA_RECHAZADA_NO_RESTAURABLE:
    "Una demora rechazada no puede restaurarse desde la papelera. Registra un nuevo cargo si procede.",
  LC_CRM_BROKER_PROTEGIDO:
    "Sólo administración o gerencia comercial puede asignar o cambiar el broker de una empresa.",
  LC_CXP_PROVEEDOR_CON_APLICACIONES:
    "El proveedor no puede cambiar mientras existan pagos, notas de crédito o anticipos aplicados.",
  LC_GARANTIA_MONTO_INVALIDO:
    "El monto del depósito en garantía debe ser mayor a cero.",
  LC_GARANTIA_EMBARQUE_NO_DISPONIBLE:
    "El embarque asociado a la garantía no existe o está en la papelera.",
  LC_GARANTIA_TC_REQUERIDO:
    "No se encontró un tipo de cambio USD/MXN válido para materializar la retención de garantía.",
  LC_PROFORMA_NO_FACTURABLE:
    "La proforma debe estar pendiente y aceptada por el cliente para marcarse como facturada.",
};
