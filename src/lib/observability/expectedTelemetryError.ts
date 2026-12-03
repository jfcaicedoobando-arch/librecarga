/** Only explicit domain validations are silent; SQLSTATE alone is not intent. */
const DOMAIN_NAMES = new Set([
  "AprobacionFacturaError", "CreditLimitError", "ValidationError", "ZodError",
  "ReglaNegocioError", "BuzonDuplicadoError",
]);
// LC_COSTO_VINCULADO_CXP (Sentry 7T): candado de costo ligado a factura de proveedor.
// LC_EMBARQUE_CERRADO: candado de cierre; el usuario ve el aviso y debe reabrir.
// LC_COT_MARGEN_BAJO_MINIMO (Sentry 8V): la autorización pide motivo al usuario.
const DOMAIN_CODES = /\bLC_(?:COT_TRANSICION_INVALIDA|TRANSICION_INVALIDA|CONFLICTO_CONCURRENCIA|(?:CRM_)?MONEDA_INCOMPATIBLE|CREDITO_TC_INVALIDO|COSTO_VINCULADO_CXP|EMBARQUE_CERRADO|COTIZACION_ACEPTACION_INCONSISTENTE|COT_MARGEN_BAJO_MINIMO|PRICING_INCOMPLETA|CONCEPTO_PROFORMADO|PERIODO_CERRADO|TRASPASO_CUENTA_INACTIVA|EMBARQUE_MARGEN_(?:PENDIENTE|CONFLICTO|NO_CALCULABLE|MOTIVO|SIN_SOLICITUD|SOLO_ADMIN|SIN_PERMISO|ESTADO_INVALIDO))\b/;
// Guards de datos (Sentry 7Q/77): el usuario ve el mensaje; no es falla de código.
const KNOWN_MESSAGES = [
  "ya está registrado en este embarque", "verifica el uuid en el sat",
  "factura duplicada", "no puedes aprobar o rechazar esta factura",
  "embarque cerrado: usa reabrir_embarque", "debe seleccionar al menos",
  "no coinciden con el resumen del proveedor de timbrado",
  // Sentry 8C: contenedor repetido; la UI muestra el aviso de pgConstraintMessages.
  "unique constraint \"contenedores_numero_unico\"",
  // Sentry 8Z: destinatario fuera de los contactos del cliente; la UI muestra el aviso.
  "no pertenecen a los contactos del cliente",
  // Sentry 93/96: faltantes de Pricing y proveedor provisional; la UI muestra el aviso.
  "faltan campos obligatorios", "pendiente de aprobación por contabilidad",
  // Sentry 9A: uso CFDI incompatible con el régimen; la UI pide corregir la ficha.
  "configura un uso cfdi compatible con el régimen del receptor",
  // Sentry 9Q: concepto repetido en catálogo SAT; la UI muestra el aviso de pgConstraintMessages.
  "unique constraint \"uniq_catalogo_claves_sat_org_patron\"",
];

export function isExpectedTelemetryError(error: unknown): boolean {
  const e = (error ?? {}) as { expected?: unknown; code?: unknown; name?: unknown; message?: unknown; cause?: { expected?: unknown } };
  if (e.expected === false || e.cause?.expected === false) return false;
  if (e.expected === true) return true;
  if (typeof e.name === "string" && DOMAIN_NAMES.has(e.name)) return true;
  const message = typeof error === "string" ? error : typeof e.message === "string" ? e.message : "";
  if (DOMAIN_CODES.test(message)) return true;
  // Sentry 97: liga de rastreo inválida; la página pública muestra su aviso.
  if (message.trim() === "not_found") return true;
  // Preserve routine permission denials without swallowing all 42501 failures.
  if (e.code === "42501" && /permission denied|row.level security policy|no tienes permisos/i.test(message)) return true;
  return KNOWN_MESSAGES.some((known) => message.toLowerCase().includes(known));
}

export function isOfflineTelemetryError(error: unknown): boolean {
  const e = error as { name?: unknown; message?: unknown; context?: { online?: unknown } } | undefined;
  if (e?.name === "AbortError") return true;
  const message = typeof e?.message === "string" ? e.message : "";
  const network = /failed to fetch|network|load failed|no se pudo conectar con el servidor/i.test(message);
  const offline = e?.context?.online === false || (typeof navigator !== "undefined" && navigator.onLine === false);
  return network && offline;
}
