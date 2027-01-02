/**
 * Índice de mensajes `LC_*` del dominio operativo.
 *
 * Importa y combina los catálogos por subdominio para respetar el
 * límite Power-of-10 de 200 líneas por archivo.
 */
import { LC_CODE_MESSAGES_OPERATIVO_AUTH } from "./lcCodeMessages.operativo.auth";
import { LC_CODE_MESSAGES_OPERATIVO_OPERACIONES } from "./lcCodeMessages.operativo.operaciones";
import { LC_CODE_MESSAGES_OPERATIVO_GARANTIAS } from "./lcCodeMessages.operativo.garantias";
import { LC_CODE_MESSAGES_OPERATIVO_GENERICOS } from "./lcCodeMessages.operativo.genericos";
import { LC_CODE_MESSAGES_EMBARQUE_MARGEN } from './lcCodeMessages.embarqueMargen';

export const LC_CODE_MESSAGES_OPERATIVO: Record<string, string> = {
  LC_ALMACEN_CARGOS_YA_CONFIRMADOS: "Los cargos de almacenaje ya se confirmaron. Actualiza el embarque para revisarlos.",
  LC_ALMACEN_CIERRE_INCOMPLETO: "Confirma el ingreso, la salida y los cargos de almacenaje antes de cerrar.",
  LC_ALMACEN_CONCEPTOS_AMBIGUOS: "Hay varios conceptos para el mismo cargo de almacenaje. Revisa los conceptos del embarque antes de confirmar.",
  LC_ALMACEN_CONCEPTOS_FALTANTES: "Faltan conceptos de almacenaje. Revisa los cargos del embarque.",
  LC_ALMACEN_CONCEPTOS_YA_DOCUMENTADOS: "Los conceptos de almacenaje ya tienen documentos vinculados. Revisa esos documentos antes de continuar.",
  LC_ALMACEN_DECISION_INVALIDA: "Selecciona una decisión válida para la solicitud de salida.",
  LC_ALMACEN_FECHAS_INCOMPLETAS: "Completa las fechas de ingreso y salida para calcular el almacenaje.",
  LC_ALMACEN_FECHA_INVALIDA: "Revisa las fechas reales de ingreso y salida. La salida debe ser igual o posterior al ingreso y ninguna fecha puede ser futura.",
  LC_ALMACEN_INGRESO_INMUTABLE: "El ingreso ya se confirmó y no se puede modificar.",
  LC_ALMACEN_MOTIVO_REQUERIDO: "Escribe el motivo del rechazo de la solicitud de salida.",
  LC_ALMACEN_NO_DISPONIBLE: "El servicio de almacenaje no está disponible para solicitar una salida.",
  LC_ALMACEN_NO_ENCONTRADO: "No encontramos el servicio de almacenaje de este embarque.",
  LC_ALMACEN_PROVEEDOR_INVALIDO: "Selecciona un proveedor válido para el almacén.",
  LC_ALMACEN_REQUEST_REQUERIDO: "Falta el identificador de la operación. Actualiza la pantalla e inténtalo de nuevo.",
  LC_ALMACEN_SALIDA_REQUERIDA: "Confirma la salida real antes de confirmar los cargos de almacenaje.",
  LC_ALMACEN_SIN_PERMISO: "Tu cuenta no tiene permiso para realizar esta operación de almacenaje.",
  LC_ALMACEN_SOLICITUD_INVALIDA: "Revisa los datos de la solicitud de salida del almacén.",
  LC_ALMACEN_SOLICITUD_NO_ENCONTRADA: "No encontramos la solicitud de salida. Actualiza la lista.",
  LC_ALMACEN_TARIFA_INVALIDA: "La tarifa de almacenaje no es válida para esta operación. Revisa la tarifa seleccionada.",
  LC_ALMACEN_TARIFA_REQUERIDA: "Selecciona una tarifa de almacenaje para calcular los cargos.",
  LC_MARGEN_TC_REQUERIDO: "Captura los tipos de cambio para calcular el margen antes de guardar.",
  LC_REAPERTURA_INTENTO_DISTINTO:
    "La reapertura ya se guardó con otros datos. Revisa el estado y el historial del embarque.",
  LC_AUDITORIA_ACCESO: "Verifica que el embarque esté disponible en la organización activa y que tengas permisos de administración.",
  LC_AUDITORIA_DATOS: "Selecciona un estado de seguimiento y escribe un motivo de entre 5 y 400 caracteres.",
  LC_AUDITORIA_VERSION: "El seguimiento del embarque cambió. Actualiza la pantalla y revisa el último registro antes de guardar.",
  LC_EMBARQUE_CONSOLIDADO: "El embarque es un antecedente documental. Consulta el expediente que conserva la operación.",
  LC_EMBARQUE_RETENIDO: "El embarque tiene una retención legal. Mientras siga vigente, no se puede cerrar, cancelar, eliminar ni fusionar.",
  LC_FUSION_ACCESO: "Esta fusión requiere un administrador de la organización activa y dos expedientes accesibles.",
  LC_FUSION_BLOQUEADA: "Hay un bloqueo para fusionar estos expedientes. Vuelve a compararlos para revisarlo.",
  LC_FUSION_COSTO_PROTEGIDO: "Este cambio afectaría un costo o su soporte en una fusión aprobada. Revisa los costos del expediente consolidado.",
  LC_FUSION_DATOS: "Revisa los folios y el motivo. Incluye los dos números de Master si difieren.",
  LC_FUSION_REVISION: "La revisión cambió. Vuelve a comparar los expedientes.",
  ...LC_CODE_MESSAGES_OPERATIVO_AUTH,
  ...LC_CODE_MESSAGES_OPERATIVO_OPERACIONES,
  ...LC_CODE_MESSAGES_OPERATIVO_GARANTIAS,
  ...LC_CODE_MESSAGES_OPERATIVO_GENERICOS,
  ...LC_CODE_MESSAGES_EMBARQUE_MARGEN,
};
