/** Adaptador de emisión de notificaciones. Las pantallas usan la API pública de appFeedback. */
import { scopedReportAction } from "@/lib/diagnostics/errorReportScope";
import { openErrorReport, rememberErrorReport, offerErrorRecovery } from "@/lib/diagnostics/errorDetailsStore";
import { buildErrorReport, type ErrorReport } from "./errorReport";
import { toast as sonnerToast } from "sonner";
import { shouldAttachDetails, buildDetailsAction } from "./appFeedback.details";
import { sanitizeToastText } from "./sanitizeToastText";
import { computeToastDedupeKey, shouldSuppressDuplicateToast, errorToastIdentity, resetToastDedupeState } from "./appFeedback.dedupe";
import type { AnyToastFn, ErrorNotifyOptions, InfoNotifyOptions } from "./appFeedback.types";
import { safeReportJson } from "@/lib/diagnostics/safeReportValue";
/** Q-08 · ids de los toasts de error vivos, para poder descartar SÓLO errores
 *  al cambiar de ruta sin borrar confirmaciones de éxito. */
const ERROR_TOAST_IDS = new Set<string>();

/**
 * Ola 17 · Higiene de toasts: id estable para deduplicar toasts de
 * éxito/aviso/info cuando el usuario da doble clic rápido. Si el call site no
 * pasa `id`, se deriva de `method` (o del título) para que el segundo toast
 * reemplace al primero en lugar de apilarse.
 */
function idDedupe(opts: InfoNotifyOptions, prefijo: string): string | number | undefined {
  if (opts.id !== undefined) return opts.id;
  if (opts.context || opts.requestId) return errorToastIdentity(opts, opts.title).replace(/^err-/, `${prefijo}-`);
  const base = opts.method ?? opts.errorCode ?? opts.title;
  return base ? `${prefijo}-${base}` : undefined;
}

/** Acción "Ver detalles" cuando hay payload de debug (o la del call site). */
function acciones(opts: InfoNotifyOptions) {
  const details = shouldAttachDetails(opts)
    ? buildDetailsAction({ ...opts, titleFinal: opts.title }) : undefined;
  const action = opts.action && details
    ? { ...opts.action, onClick: details.scopeAction(opts.action.onClick) } : opts.action ?? details;
  return { action, cancel: opts.action ? details : undefined,
    onDismiss: details?.onToastClose, onAutoClose: details?.onToastClose };
}

/** Emite un toast de advertencia (no bloquea). Puede llevar "Ver detalles". */
export function notifyWarning(
  _toast: AnyToastFn | undefined,
  opts: InfoNotifyOptions,
) {
  mostrarAdvertencia(opts);
}

function mostrarAdvertencia(opts: InfoNotifyOptions) {
  // All warnings can represent a blocked/partial workflow, even without an exception.
  const controls = acciones({ ...opts, showDetails: true });
  const descripcionSaneada = sanitizeToastText(opts.description);
  // Stable ID replaces repeated warnings but always refreshes their JSON.
  return sonnerToast.warning(sanitizeToastText(opts.title) ?? "Aviso", {
    description: descripcionSaneada,
    duration: opts.persistent ? Infinity : opts.duration,
    id: idDedupe(opts, "warn"),
    position: opts.position,
    ...controls,
  });
}

/** Emite un toast de éxito. Puede llevar "Ver detalles" si se pasa error/context/etc. */
export function notifySuccess(
  _toast: AnyToastFn | undefined,
  opts: InfoNotifyOptions,
) {
  const controls = acciones(opts);
  const descripcionSaneada = sanitizeToastText(opts.description);
  const dedupeKey = noticeKey("success", opts, descripcionSaneada);
  // An actionable notice must replace its callback, even when its text is unchanged.
  if (!opts.action && !shouldAttachDetails(opts) && shouldSuppressDuplicateToast(dedupeKey)) return;
  sonnerToast.success(sanitizeToastText(opts.title) ?? "Operación completada", {
    description: descripcionSaneada,
    duration: opts.persistent ? Infinity : opts.duration,
    id: idDedupe(opts, "ok"),
    position: opts.position,
    ...controls,
  });
}

/** Emite un toast informativo (neutro). Puede llevar "Ver detalles". */
export function notifyInfo(
  _toast: AnyToastFn | undefined,
  opts: InfoNotifyOptions,
) {
  const controls = acciones(opts);
  const descripcionSaneada = sanitizeToastText(opts.description);
  const dedupeKey = noticeKey("info", opts, descripcionSaneada);
  // Keep the latest action (e.g. Undo); the stable ID prevents stacking duplicates.
  if (!opts.action && !shouldAttachDetails(opts) && shouldSuppressDuplicateToast(dedupeKey)) return;
  sonnerToast.info(sanitizeToastText(opts.title) ?? "Información", {
    description: descripcionSaneada,
    duration: opts.persistent ? Infinity : opts.duration,
    id: idDedupe(opts, "info"),
    position: opts.position,
    ...controls,
  });
}

function noticeKey(kind: string, opts: InfoNotifyOptions, description?: string) {
  return computeToastDedupeKey(kind, opts.title, description,
    safeReportJson({ method: opts.method, requestId: opts.requestId, context: opts.context }));
}

/** Emisión del toast de error (id estable y acción "Ver detalles").
 *  Extraída de `notifyError` para respetar el tope de complejidad. */
export function emitirToastError(args: {
  opts: ErrorNotifyOptions;
  computedTitle: string;
  description: string | undefined;
  debug: ReturnType<typeof buildErrorReport>;
}) {
  const { opts, computedTitle, description, debug } = args;
  const { action } = opts;
  // Identity includes operation/entity; repeated failures update their report.
  const errorToastId = errorToastIdentity(opts, computedTitle);
  // Updating a toast keeps the newest report instead of suppressing it.
  rememberErrorReport(debug);
  ERROR_TOAST_IDS.add(errorToastId);
  // Validation also has route/version/message and can be shared as JSON.
  const detallesAction = { label: "Ver detalles", onClick: () => openErrorReport(debug) };
  sonnerToast.error(computedTitle, {
    description,
    // Replace the same operation without suppressing its newest diagnostic.
    id: errorToastId,
    position: opts.position,
    duration: 8000,
    // Q-08: si hay acción primaria (Reintentar), "Ver detalles" baja a secundaria.
    action: action ? { ...action, onClick: scopedReportAction(debug, action.onClick) } : detallesAction,
    cancel: action ? detallesAction : undefined,
    onDismiss: () => { ERROR_TOAST_IDS.delete(errorToastId); offerErrorRecovery(debug); },
    onAutoClose: () => { ERROR_TOAST_IDS.delete(errorToastId); offerErrorRecovery(debug); },
  });
}

/** Descarta SÓLO los toasts de error vivos (p. ej. al cambiar de ruta, Q-08).
 *  Las confirmaciones de éxito/aviso sobreviven a la navegación para que el
 *  usuario alcance a leer "Guardado correctamente" tras un redirect.
 *  Punto único de acceso a `sonner` para no importarlo desde componentes. */
export function dismissAllToasts() {
  for (const id of ERROR_TOAST_IDS) sonnerToast.dismiss(id);
  ERROR_TOAST_IDS.clear();
  resetToastDedupeState();
  offerErrorRecovery();
}

/** Conserva la identidad, duración y cierre individual de los avisos de useToast. */
export function emitirAvisoCompatible(opts: {
  variant: "default" | "destructive" | "warning" | "success";
  title: string;
  description?: string;
  duration?: number;
  debug?: ErrorReport;
}) {
  if (opts.variant === "warning" && !opts.debug) return mostrarAdvertencia(opts);
  const title = sanitizeToastText(opts.title) ?? "";
  const description = sanitizeToastText(opts.description);
  const report = opts.debug ?? (opts.variant === "destructive"
    ? buildErrorReport({ title, description, method: "LEGACY_TOAST" }) : undefined);
  if (report) rememberErrorReport(report);
  const action = report ? { label: "Ver detalles", onClick: () => openErrorReport(report) } : undefined;
  const base = { description, duration: report ? Infinity : opts.duration, action };
  switch (opts.variant) {
    case "destructive": return sonnerToast.error(title, base);
    case "warning": return sonnerToast.warning(title, base);
    case "success": return sonnerToast.success(title, base);
    default: return sonnerToast(title, base);
  }
}

export function dismissToast(id?: string | number) {
  return sonnerToast.dismiss(id);
}
