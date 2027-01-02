import { mensajeFiscalRep } from "../_shared/fuenteFiscalRep.ts";
import { ConflictoFechasRep, diagnosticoRep } from "../_shared/diagnosticoRep.ts";
import { falloCuota } from "./cuota.ts";
import { enlacesRep } from "./rep.ts";
import { z } from "npm:zod@4.6.7";

const erroresFx = new Map([
  ["AG19_DATOS", "Verifica folios, cliente, documentos y tipo de cambio."],
  ["AG19_PERMISO", "Comprueba tus permisos contables en la empresa activa."],
  ["AG19_REVISAR", "Revisa las aplicaciones existentes y la clasificación de la línea."],
  ["AG19_CAMBIO", "La propuesta cambió o venció. Vuelve a revisar el abono."],
  ["AG19_PERIODO", "Revisa el periodo y la versión del estado de agosto."],
  ["AG19_MOVIMIENTO", "Hay un apunte posible, ignorado o con vínculos. Revisa el auxiliar antes de continuar."],
  ["AG19_XML", "Revisa los XML originales y el cliente del expediente."],
  ["LC_FX_REVISAR", "Vuelve a consultar el par y comprueba ambas evidencias en Tesorería."],
  ["LC_FX_EXISTENTE", "Ya hay un movimiento posible. Comprueba los dos auxiliares antes de continuar."],
  ["LC_FX_AMBIGUA", "No hay una coincidencia única. Revisa las dos cuentas en Tesorería."],
  ["LC_FX_PERIODO", "Comprueba la fecha y que ambas cuentas tengan el periodo abierto."],
  ["LC_FX_DATOS", "Verifica la cuenta, las líneas y los datos del traspaso."],
  ["LC_FX_ACCESO", "Verifica tus permisos para revisar este traspaso en LibreCarga."],
]);

const erroresNc = new Map([
  ["MCP_BLOQUEO", "Consulta lc_revisar_vinculos_nc y resuelve los bloqueos antes de solicitar autorización."],
  ["MCP_NC_SEGUIMIENTO", "Resultado sin confirmar. Recupera el acuse con lc_revisar_vinculos_nc para la misma nota y factura. No repitas la decisión."],
]);

const erroresRep = new Map([
  ["MCP_AGRUPADO_PERMISO", "Verifica el permiso fiscal de la conexión y la empresa activa."],
  ["MCP_AGRUPADO_DOCUMENTOS", "Revisa los XML originales de las facturas y todas las notas de crédito relacionadas."],
  ["MCP_AGRUPADO_CLIENTE", "Comprueba los datos fiscales del emisor y del cliente de todos los XML."],
  ["MCP_AGRUPADO_PROVEEDOR", "No se pudo validar al emisor o sus antecedentes en Facturapi. Consulta el movimiento antes de continuar."],
  ["MCP_AGRUPADO_DATOS", "Revisa el abono, las facturas históricas y el desglose en MXN con Contabilidad."],
  ["MCP_AGRUPADO_CAMBIO", "El abono o sus documentos cambiaron. Consulta el movimiento y revisa una nueva vista previa antes de autorizar."],
  ["MCP_AGRUPADO_VIGENCIA", "No se pudo confirmar la vigencia fiscal. Verifica los CFDI con Contabilidad."],
  ["MCP_AGRUPADO_REVISION", "Comprueba la revisión del resumen autorizado y el estado del movimiento antes de continuar."],
  ["MCP_AGRUPADO_DUPLICADO", "Hay una operación previa. Revisa el movimiento y los UUID fiscales sin registrar otro pago."],
  ["MCP_AGRUPADO_PENDIENTE", "Resultado sin confirmar. Usa lc_consultar_rep_agrupado con el mismo movimiento. No repitas el timbrado."],
  ["MCP_REP_XML", "No pude recuperar el XML exacto. Verifica el UUID, la cuenta, el respaldo y el tamaño del lote."],
  ["MCP_REP_BOVEDA", "Envío sin confirmar. Revisa la Bóveda y reintenta con la misma referencia y los mismos documentos en el mismo orden."],
  ["MCP_REP_SOLICITUD", "No encontré una única propuesta propia. Revisa el historial local y proporciona la solicitud exacta."],
  ["MCP_REP_PERMISO", "Verifica el permiso de sustitución fiscal de esta conexión y la vigencia de tu propuesta."],
  ["MCP_REP_VIGENCIA", "No se confirmó que el original esté vigente y sea cancelable. Consulta su estado antes de autorizar."],
  ["MCP_REP_SEGUIMIENTO", "Resultado sin confirmar. Consulta la misma solicitud con lc_actualizar_sustitucion_rep. No repitas el timbrado ni la cancelación."],
]);

function mensajeConocido(code: string) {
  if (code.startsWith("MCP_AGRUPADO_")) return erroresRep.get(code);
  if (code.startsWith("MCP_REP_")) return erroresRep.get(code) ?? mensajeFiscalRep(code.slice(4));
  return erroresNc.get(code) ?? erroresFx.get(code);
}

function mensajeCuota(segundos?: number) {
  const espera = segundos === undefined ? "un minuto" : segundos === 1 ? "1 segundo" : `${segundos} segundos`;
  return `Se alcanzó el límite. Espera ${espera}.`;
}

export function safeError(code = "", retryAfter?: number) {
  const mensaje = mensajeConocido(code);
  if (mensaje) return mensaje;
  switch (code) {
    case "MCP_AVISO":
      return "Completa el expediente de la remesa en Tesorería y verifica el aviso de las partidas actuales.";
    case "MCP_IGNORADO":
      return "Movimiento ignorado. Revisa el motivo en Tesorería antes de continuar.";
    case "MCP_EXISTENTE":
      return "Ya hay un registro posible. Revisa el movimiento y propone sólo el vínculo.";
    case "MCP_AMBIGUA":
      return "Revisa la referencia, las coincidencias y las aclaraciones en LibreCarga.";
    case "MCP_PERIODO":
      return "Fecha futura o periodo cerrado.";
    case "MCP_FACTURA":
      return "Revisa la factura, su aprobación, fecha, moneda y saldo.";
    case "MCP_IMPORTE":
      return "Verifica la cuenta, saldo, signo, moneda y tipo de cambio.";
    case "MCP_CLAVE":
      return "La clave corresponde a otro intento. Recupera la propuesta original.";
    case "MCP_LIMITE":
      return mensajeCuota(retryAfter);
    case "MCP_VERSION":
      return "El estado cambió de versión. Consulta la cobertura y reinicia la revisión.";
    case "MCP_PROYECCION":
      return "Las filas del auxiliar difieren de la lectura verificada. Revisa el estado en LibreCarga.";
    case "MCP_RANGO":
      return "Revisa la cuenta y limita el rango al periodo solicitado.";
    default:
      return "No se completó la solicitud. Verifica el acceso y los datos en LibreCarga.";
  }
}

export interface DiagnosticoFiscal {
  conflicto: ConflictoFechasRep;
  documento: string;
  pago: string;
}

export type ErrorHerramienta = { error?: unknown; diagnosticoFiscal?: DiagnosticoFiscal; retry_after?: number };

function detalleRep(code: string, base: string, datos?: DiagnosticoFiscal) {
  if (!code.startsWith("MCP_REP_")) return {};
  const diagnostico = diagnosticoRep(code.slice(4), datos?.conflicto);
  if (code === "MCP_REP_FECHA_FACTURA" && datos?.conflicto instanceof ConflictoFechasRep
    && z.uuid().safeParse(datos.documento).success && z.uuid().safeParse(datos.pago).success) {
    return enlacesRep({ diagnostico, documento: datos.documento, pago: datos.pago }, base);
  }
  return { diagnostico };
}

export function failure(code: unknown, base: string, datos?: DiagnosticoFiscal, retryAfter?: number) {
  const known = [
    ...erroresFx.keys(), ...erroresRep.keys(), ...erroresNc.keys(),
    "MCP_REP_TASA", "MCP_REP_FECHA", "MCP_REP_XML", "MCP_REP_PARCIALIDAD",
    "MCP_REP_IDENTIDAD", "MCP_REP_PERFIL", "MCP_REP_IMPUESTOS",
    "MCP_REP_RETENCIONES", "MCP_REP_REPARTO", "MCP_REP_FECHA_FACTURA", "MCP_REP_TOTALES",
    "MCP_REP_ACTIVO", "MCP_REP_BANCO", "MCP_REP_ORIGEN", "MCP_REP_VERSION", "MCP_REP_COINCIDE",
    "MCP_ACCESO",
    "MCP_AVISO",
    "MCP_IGNORADO",
    "MCP_OAUTH_ACCESS",
    "MCP_DATOS",
    "MCP_CLAVE",
    "MCP_AMBIGUA",
    "MCP_REVISAR",
    "MCP_EXISTENTE",
    "MCP_PERIODO",
    "MCP_FACTURA",
    "MCP_IMPORTE",
    "MCP_VERSION",
    "MCP_PROYECCION",
    "MCP_RANGO",
    "MCP_LIMITE",
  ];
  const error = typeof code === "string" && known.includes(code) ? code : "MCP_ERROR";
  return {
    error,
    ...detalleRep(error, base, datos),
    ...((erroresRep.has(error) || erroresNc.has(error)) && { mensaje: safeError(error) }),
    ...(error === "MCP_LIMITE" && retryAfter !== undefined && { retry_after: retryAfter }),
    retryable: error === "MCP_LIMITE",
    nextAction: error === "MCP_AGRUPADO_PENDIENTE" ? "lc_consultar_rep_agrupado" :
      erroresNc.has(error) ? "lc_revisar_vinculos_nc" :
      error === "MCP_REP_SEGUIMIENTO" ? "lc_actualizar_sustitucion_rep" :
      error === "MCP_VERSION" || error === "MCP_REP_VERSION"
        ? "refresh"
        : error === "MCP_LIMITE"
          ? "wait"
          : error === "MCP_RANGO"
            ? "narrow"
            : "review_in_erp",
  };
}

export function falloHerramienta(r: ErrorHerramienta, base: string, challenge?: string) {
  const { error, diagnosticoFiscal } = r;
  const retryAfter = falloCuota(r)?.retry_after;
  return {
    isError: true,
    structuredContent: failure(error, base, diagnosticoFiscal, retryAfter),
    content: [{ type: "text", text: safeError(typeof error === "string" ? error : undefined, retryAfter) }],
    ...(challenge !== undefined && error === "MCP_OAUTH_ACCESS" ? { _meta: { "mcp/www_authenticate": [challenge] } } : {}),
  };
}
