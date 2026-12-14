/**
 * Helpers unificados para emitir toasts en TODA la aplicación con severidades
 * consistentes.
 *
 * v12.16.0 — Backend unificado a **Sonner**. Las firmas públicas conservan el
 * primer parámetro `toast` por compatibilidad con los ~70 call sites previos,
 * pero internamente se emite siempre vía `sonner.toast.*`.
 *
 * v13.308.7 — Cobertura 100% de "Ver detalles":
 *   - `notifyError` (ya lo tenía)
 *   - `notifySuccess`, `notifyWarning`, `notifyInfo` (nuevo): aceptan
 *     `error?`, `context?`, `method?`, `payload?`, `requestId?`,
 *     `showDetails?`. Si viene cualquiera de esos campos, el toast lleva
 *     acción **"Ver detalles"** que abre `ErrorDetailsDialog` con reporte
 *     copiable. Los avisos y errores siempre permiten abrir el JSON.
 *
 * Estándar:
 *   - error     → sonner.error (8s + "Ver detalles", siempre; recuperación en memoria)
 *   - warning   → sonner.warning ("Ver detalles", siempre)
 *   - success   → sonner.success ("Ver detalles" si hay debug)
 *   - info      → sonner.info ("Ver detalles" si hay debug)
 */
import { buildErrorReport } from "./errorReport";
import { reportCaughtError } from "@/lib/observability/reportCaughtError";
import { emitirToastError, notifyWarning } from "./appFeedback.notices";
import { shouldReportToSentry } from "./appFeedback.sentry";
import { sanitizeToastText } from "./sanitizeToastText";
import type { AnyToastFn, ErrorNotifyOptions } from "./appFeedback.types";


export * from "./appFeedback.types";
export * from "./appFeedback.sentry";

/** Emite un toast bloqueante (error) con payload de debug copiable. */
/** Título por defecto del toast de error según paso/fase (extraído para
 *  mantener `notifyError` bajo el límite de complejidad del linter). */
function tituloPorDefecto(step: number | undefined, stepLabel: string | undefined, phase: string | undefined): string {
  if (typeof step === "number") {
    const label = sanitizeToastText(stepLabel);
    return label ? `Revisa el Paso ${step}: ${label}` : `Revisa el Paso ${step}`;
  }
  if (phase) return `Error: ${phase}`;
  return "Error";
}


function originalDescription(opts: ErrorNotifyOptions): string | undefined {
  return opts.description ?? opts.message ?? (opts.errors ? Object.values(opts.errors)[0] : undefined);
}

export function notifyError(_toast: AnyToastFn | undefined, opts: ErrorNotifyOptions) {
  const {
    step, stepLabel, phase, errors, title, error, context,
    errorCode, method, payload, requestId,
  } = opts;
  // R-07: nunca imprimimos HTML crudo (páginas de error de proxy) en el toast.
  const fullDescription = originalDescription(opts);
  const description = sanitizeToastText(fullDescription);

  // v13.792.1 — Errores de dominio ESPERADOS (`expected: true`, p. ej.
  // `BuzonDuplicadoError` del buzón CxP): no son fallas, son validaciones de
  // negocio. Aviso amable CON reporte copiable, pero SIN enviarlo a Sentry.
  if ((error as { expected?: unknown } | null | undefined)?.expected === true) {
    notifyWarning(undefined, {
      ...opts,
      title: title ?? "Aviso",
      description: fullDescription ?? (error instanceof Error ? error.message : undefined),
      showDetails: true,
    });
    return;
  }

  // R-07: el título también puede venir de `err.message` con HTML crudo.
  const computedTitle =
    sanitizeToastText(title) ?? tituloPorDefecto(step, stepLabel, phase);

  const debug = buildErrorReport({
    title: title ?? computedTitle,
    description: fullDescription,
    phase,
    step,
    error,
    context,
    errorCode,
    method,
    requestId,
    payload,
    errors,
  });

  emitirToastError({ opts, computedTitle, description, debug });

  // 13.301.59: a Sentry sólo error real (no auth / validación / red transitoria).
  if (shouldReportToSentry(error)) {
    reportCaughtError(
      error,
      {
        feature: phase ?? "ui_notify",
        op: method ?? (typeof step === "number" ? `step_${step}` : "unknown"),
      },
      {
        ...(context ?? {}),
        step,
        errorCode,
        title: computedTitle,
        description,
        payload,
        requestId,
      },
    );
  }
}

export { dismissAllToasts, notifyWarning, notifySuccess, notifyInfo } from "./appFeedback.notices";
