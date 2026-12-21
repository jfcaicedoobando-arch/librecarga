import { LC_CODE_MESSAGES_FINANCIERO } from "@/lib/errors/lcCodeMessages.financiero";
import { supabase } from "@/integrations/supabase/client";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";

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
  | "retry"
  | "sale"
  | "purchase"
  | "shipment"
  | "exceptions"
  | "exception-action"
  | "exception-history"
  | "detail";

const failures: Record<string, string> = {
  LC_INVALID_CODE_OR_RFC: "Verifica el RFC y genera un código nuevo en LibrePaq.",
  LC_NOT_CONNECTED: "La vinculación dejó de estar activa. Desvincula para volver a conectar.",
  LC_CUTOFF_MISMATCH: LC_CODE_MESSAGES_FINANCIERO.LC_CUTOFF_MISMATCH,
  LC_OPENING_LOCKED: "Ya hay aperturas aprobadas o vinculadas. Conserva la fecha de corte original.",
  LC_ALREADY_CONNECTED: "Esta empresa ya tiene una vinculación o un corte registrado.",
  LC_RFC_CHANGED: "El RFC registrado cambió. Revisa la vinculación.",
};
export async function bridge<T>(
  org: string,
  action: BridgeAction,
  options: Record<string, unknown> = {},
): Promise<T> {
  const scope = captureAuthOperationScope();
  if (!org || scope.organizationId !== org) throw new Error("Selecciona la organización.");
  const { data, error } = await supabase.functions.invoke<T>("librepaq-sync", {
    body: { ...options, action, org },
  });
  scope.assertCurrent();
  if (error || data == null) {
    const detail: unknown = error?.context instanceof Response
      ? await error.context.clone().json().catch(() => null)
      : null;
    const message = detail && typeof detail === "object" && "error" in detail && typeof detail.error === "string"
      ? detail.error
      : "";
    throw new Error(failures[message] || message || "No se pudo consultar LibrePaq.");
  }
  return data;
}
