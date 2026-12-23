import { LC_CODE_MESSAGES_FINANCIERO } from "@/lib/errors/lcCodeMessages.financiero";
import { supabase } from "@/integrations/supabase/client";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { FunctionsFetchError } from "@supabase/supabase-js";
import type { Inspection } from "../diagnosis";

export type BridgeAction =
  | "status"
  | "connect"
  | "pause"
  | "resume"
  | "history-preview"
  | "seed-month"
  | "seed"
  | "sync"
  | "revoke"
  | "catalogs"
  | "reconciliation"
  | "closing-detail"
  | "share-close"
  | "retry"
  | "sale"
  | "purchase"
  | "shipment"
  | "exceptions"
  | "exception-action"
  | "exception-history"
  | "detail";

const failures: Record<string, string> = {
  LC_MONTHLY_PERIOD: "Elige el día para comparar saldos, desde el inicio de la integración hasta hoy.",
  LC_MONTHLY_INVALID: "El resumen no coincide con la vinculación. Actualiza los saldos.",
  LC_MONTHLY_STALE: "Ya hay un corte más reciente. Actualiza los saldos.",
  LC_MONTHLY_CONFLICT: "El corte cambió. Actualiza los saldos antes de volver a compartir.",
  LC_SUSPENDED: "La conexión está suspendida. Consulta el estado de la integración.",
  LC_INVALID_CODE_OR_RFC: "Verifica el RFC y genera un código nuevo en LibrePaq.",
  LC_NOT_CONNECTED: "La vinculación dejó de estar activa. Desvincula para volver a conectar.",
  LC_CUTOFF_MISMATCH: LC_CODE_MESSAGES_FINANCIERO.LC_CUTOFF_MISMATCH,
  LC_OPENING_LOCKED: "Ya hay aperturas aprobadas o vinculadas. Conserva la fecha de inicio original.",
  LC_ALREADY_CONNECTED: "Esta empresa ya tiene una vinculación o una fecha de inicio registrada.",
  LC_RFC_CHANGED: "El RFC registrado cambió. Revisa la vinculación.",
};

// El SDK incluye la petición o el cuerpo en context. Al monitor sólo se envía la causa acotada.
export class InvoiceReadError extends Error {
  readonly transient: boolean;

  constructor(readonly status?: number, readonly transport?: "fallo de red" | "conexión interrumpida") {
    const reason = status ? `HTTP ${status}` : transport ?? "respuesta inválida";
    super(`No se pudo consultar el estado contable en LibrePaq (${reason}).`);
    this.name = transport ? "FunctionsFetchError" : "InvoiceReadError";
    this.transient = status ? [408, 429, 502, 503, 504].includes(status) : !!transport;
  }
}

function invoiceError(error: unknown, response?: Response) {
  if (response) return new InvoiceReadError(response.ok ? undefined : response.status);
  const source: unknown = error instanceof FunctionsFetchError ? error.context : error;
  if (source && typeof source === "object" && "name" in source && source.name === "AbortError") {
    return new InvoiceReadError(undefined, "conexión interrumpida");
  }
  if (error instanceof FunctionsFetchError && source instanceof TypeError) {
    return new InvoiceReadError(undefined, "fallo de red");
  }
  return new InvoiceReadError();
}

// Al salir del documento algunos navegadores rechazan fetch unas decenas de ms antes de pagehide.
// Sólo damos margen al rechazo sin respuesta HTTP. No se repite la petición.
function esperarSalida(signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    function terminar() {
      clearTimeout(timer);
      signal.removeEventListener("abort", terminar);
      resolve();
    }
    const timer = setTimeout(terminar, 100);
    signal.addEventListener("abort", terminar, { once: true });
  });
}

async function mensajePuente(response?: Response) {
  const detail: unknown = await response?.clone().json().catch(() => null);
  const message = detail && typeof detail === "object" && "error" in detail && typeof detail.error === "string"
    ? detail.error
    : "";
  return failures[message] || message || "No se pudo consultar LibrePaq.";
}

export async function bridge<T>(
  org: string,
  action: BridgeAction,
  options: Record<string, unknown> = {},
  signal?: AbortSignal,
): Promise<T> {
  const scope = captureAuthOperationScope();
  if (!org || scope.organizationId !== org) throw new Error("Selecciona la organización.");
  const { data, error, response } = await supabase.functions.invoke<T>("librepaq-sync", {
    body: { ...options, action, org },
    ...(signal && { signal }),
  });
  signal?.throwIfAborted();
  scope.assertCurrent();
  if (error || data == null) {
    const http = response ?? (error?.context instanceof Response ? error.context : undefined);
    if (action === "sale" || action === "purchase") {
      const failure = invoiceError(error, http);
      if (failure.transport && signal) {
        await esperarSalida(signal);
        signal.throwIfAborted();
        scope.assertCurrent();
      }
      throw failure;
    }
    throw new Error(await mensajePuente(http));
  }
  return data;
}

export async function inspectInvoice(org: string, kind: "sale" | "purchase", id: string, signal: AbortSignal) {
  const data = await bridge<Inspection>(org, kind, { id }, signal);
  if (typeof data.linked !== "boolean" || !Array.isArray(data.events) ||
      (data.draftIssue != null && typeof data.draftIssue !== "string") ||
      !data.events.every((row) => typeof row?.kind === "string" && typeof row.source === "string" &&
        [row.id, row.reference, row.issue, row.polizaId, row.status].every((field) => field == null || typeof field === "string"))) {
    throw new InvoiceReadError();
  }
  return data;
}
