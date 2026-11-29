/**
 * fetchWithRetry: wrapper resiliente sobre `fetch` con:
 * - Timeout vía AbortController (default 60s).
 * - Reintentos automáticos (default 3 intentos: original + 2 retries).
 * - Backoff progresivo (default 1s, 3s).
 * - Sólo reintenta errores transitorios: TypeError "Failed to fetch",
 *   AbortError por timeout, y respuestas 408/429/5xx.
 * - Permite construir el `RequestInit` por intento (vital cuando el body
 *   es un FormData con un File, ya que el stream se consume al enviar).
 */

export interface FetchRetryOptions {
  /** Timeout por intento individual. Default 60000ms. */
  timeoutMs?: number;
  /** Número total de intentos (incluyendo el primero). Default 3. */
  maxAttempts?: number;
  /** Pausa antes de cada reintento. Default [1000, 3000]. */
  backoffMs?: number[];
  /** Callback opcional notificado en cada reintento (para Sentry breadcrumbs, logs). */
  onRetry?: (info: { attempt: number; reason: string }) => void;
}

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);
const DEFAULT_BACKOFF = [1000, 3000];
const MAX_RETRY_AFTER_MS = 30_000;

function isTransientError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === "AbortError") return true;
  return err.name === "TypeError" && /failed to fetch|network|load failed/i.test(err.message);
}

function describeError(err: unknown): string {
  return err instanceof Error ? `${err.name}:${err.message}` : "unknown";
}

function parseRetryAfterMs(res: Response): number | undefined {
  const raw = res.headers?.get?.("Retry-After")?.trim();
  if (!raw) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(raw)) {
    return Math.min(Math.max(0, Math.round(Number(raw) * 1000)), MAX_RETRY_AFTER_MS);
  }
  const dateMs = Date.parse(raw);
  if (Number.isFinite(dateMs)) {
    return Math.min(Math.max(0, dateMs - Date.now()), MAX_RETRY_AFTER_MS);
  }
  return undefined;
}

function combineSignals(
  callerSignal: AbortSignal | null | undefined,
  timeoutSignal: AbortSignal,
): { signal: AbortSignal; cleanup: () => void } {
  if (!callerSignal) return { signal: timeoutSignal, cleanup: () => {} };
  if (typeof AbortSignal.any === "function") {
    return { signal: AbortSignal.any([callerSignal, timeoutSignal]), cleanup: () => {} };
  }
  const merged = new AbortController();
  const forward = (src: AbortSignal) => {
    if (!merged.signal.aborted) merged.abort(src.reason);
  };
  if (callerSignal.aborted) forward(callerSignal);
  else if (timeoutSignal.aborted) forward(timeoutSignal);
  const onCaller = () => forward(callerSignal);
  const onTimeout = () => forward(timeoutSignal);
  callerSignal.addEventListener("abort", onCaller, { once: true });
  timeoutSignal.addEventListener("abort", onTimeout, { once: true });
  return {
    signal: merged.signal,
    cleanup: () => {
      callerSignal.removeEventListener("abort", onCaller);
      timeoutSignal.removeEventListener("abort", onTimeout);
    },
  };
}

function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(t);
      reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    };
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

interface AttemptResult {
  /** Si está definido, el loop debe terminar y devolver esto. */
  finalResponse?: Response;
  /** Si está definido, el loop debe terminar y lanzar. */
  fatalError?: unknown;
  /** Si está definido, hubo un fallo retryable; el loop continúa. */
  retryReason?: string;
  /** Retry-After parseado (ms) cuando el servidor lo indicó. */
  retryAfterMs?: number;
  /** Señal del caller para respetar cancelación en el backoff. */
  callerSignal?: AbortSignal | null;
}

async function runAttempt(
  url: string,
  buildInit: () => RequestInit,
  timeoutMs: number,
  isLast: boolean,
): Promise<AttemptResult> {
  const init = buildInit();
  const callerSignal = init.signal;
  if (callerSignal?.aborted) {
    return { fatalError: callerSignal.reason ?? new DOMException("Aborted", "AbortError") };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const { signal, cleanup } = combineSignals(callerSignal, ctrl.signal);
  try {
    const res = await fetch(url, { ...init, signal });
    if (res.ok || !RETRYABLE_STATUS.has(res.status) || isLast) {
      return { finalResponse: res };
    }
    const retryAfterMs = parseRetryAfterMs(res);
    void res.body?.cancel?.();
    return { retryReason: `http_${res.status}`, retryAfterMs, callerSignal };
  } catch (err) {
    if (callerSignal?.aborted || !isTransientError(err) || isLast) {
      return { fatalError: err };
    }
    return { retryReason: describeError(err), callerSignal };
  } finally {
    clearTimeout(timer);
    cleanup();
  }
}

export async function fetchWithRetry(
  url: string,
  initOrBuilder: RequestInit | (() => RequestInit),
  opts: FetchRetryOptions = {},
): Promise<Response> {
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const maxAttempts = opts.maxAttempts ?? 3;
  const backoff = opts.backoffMs ?? DEFAULT_BACKOFF;
  const buildInit = typeof initOrBuilder === "function" ? initOrBuilder : () => initOrBuilder;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const result = await runAttempt(url, buildInit, timeoutMs, attempt === maxAttempts);
    if (result.finalResponse) return result.finalResponse;
    if (result.fatalError !== undefined) throw result.fatalError;
    opts.onRetry?.({ attempt, reason: result.retryReason ?? "unknown" });
    const fallbackPause = backoff[attempt - 1] ?? backoff[backoff.length - 1] ?? 1000;
    const pause = result.retryAfterMs ?? fallbackPause;
    await sleep(pause, result.callerSignal);
  }
  // Inalcanzable: el último intento siempre cierra con finalResponse o fatalError.
  throw new Error("fetchWithRetry: agotó intentos sin resultado");
}
