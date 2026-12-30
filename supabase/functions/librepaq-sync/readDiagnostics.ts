import { requireResult, SyncError } from "./client.ts";

type ReadAction = "reconciliation" | "closing-detail" | "history-preview";
type ReadPhase = "authentication" | "access" | "connection" | "fiscal-identity"
  | "closing-summary" | "closing-detail" | "history-preview" | "destination";
type ReadCode = "LC_BRIDGE_CLOSING_REVIEW_REQUIRED" | "LC_BRIDGE_HISTORY_REVIEW_REQUIRED" | "LC_BRIDGE_INVALID_PERIOD";

export class BridgeReadRejection extends SyncError {
  constructor(message: string, status: 409 | 422, readonly code: ReadCode) {
    super(message, status);
  }
}

export function syncErrorBody(error: SyncError) {
  return error instanceof BridgeReadRejection ? { error: error.message, code: error.code } : { error: error.message };
}

type DatabaseError = { code?: unknown; message?: unknown };
const databaseError = (error: unknown) => error && typeof error === "object" ? error as DatabaseError : undefined;

export function isReadGuard(error: unknown, message: string) {
  const fault = databaseError(error);
  return fault?.code === "22023" && fault.message === message;
}

export class BridgeReadDiagnostics {
  private phase: ReadPhase = "authentication";
  private technicalCode?: string;

  constructor(private readonly action: ReadAction) {}

  enter(phase: ReadPhase) {
    this.phase = phase;
    this.technicalCode = undefined;
  }

  recordDatabaseError(error: unknown) {
    const code = databaseError(error)?.code;
    if (typeof code === "string" && /^(?:(?:[0-9][0-9A-Z]|F0|HV|P0|XX)[0-9A-Z]{3}|PGRST[0-9]{3})$/.test(code)) {
      this.technicalCode = code;
    }
  }

  context() {
    return {
      action: this.action,
      phase: this.phase,
      ...(this.technicalCode && { technical_code: this.technicalCode }),
    };
  }
}

export function startBridgeReadDiagnostics(action: unknown) {
  return action === "reconciliation" || action === "closing-detail" || action === "history-preview"
    ? new BridgeReadDiagnostics(action)
    : undefined;
}

export function requireBridgeReadResult<T>(result: { data: T; error: unknown }, diagnostics?: BridgeReadDiagnostics): T {
  diagnostics?.recordDatabaseError(result.error);
  return requireResult(result);
}
