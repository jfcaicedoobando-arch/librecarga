export function safeError(code?: string) {
  switch (code) {
    case "MCP_REP_ACTIVO":
      return "Ya existe una propuesta o sustitución. Consulta el estado y continúa desde el cobro en LibreCarga.";
    case "MCP_REP_BANCO":
      return "Comprueba que haya un único abono conciliado y aplicaciones vigentes por el total del cobro.";
    case "MCP_REP_ORIGEN":
      return "No se pudo cotejar un REP con su XML y factura. Pide a Contabilidad que revise el origen.";
    case "MCP_REP_VERSION":
      return "Cambió la revisión. Obtén otra vista previa antes de preparar.";
    case "MCP_REP_COINCIDE":
      return "El REP y el cobro ya coinciden. No corresponde una sustitución por diferencia de importe.";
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
      return "Se alcanzó el límite. Espera un minuto.";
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

export function failure(code: unknown) {
  const known = [
    "MCP_REP_ACTIVO", "MCP_REP_BANCO", "MCP_REP_ORIGEN", "MCP_REP_VERSION", "MCP_REP_COINCIDE",
    "MCP_ACCESO",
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
    retryable: error === "MCP_LIMITE",
    nextAction:
      error === "MCP_VERSION" || error === "MCP_REP_VERSION"
        ? "refresh"
        : error === "MCP_LIMITE"
          ? "wait"
          : error === "MCP_RANGO"
            ? "narrow"
            : "review_in_erp",
  };
}
