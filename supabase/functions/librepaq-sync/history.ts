import { type Link, type SupabaseClient, SyncError } from "./client.ts";
import { type BridgeReadDiagnostics, BridgeReadRejection, isReadGuard, requireBridgeReadResult } from "./readDiagnostics.ts";

interface HistoryInput {
  action: string;
  month?: string;
  cutoff?: string;
  historyMonth?: string | null;
}

// Los clientes anteriores no conocen el modo mensual. Pueden continuar con
// el alcance completo, pero no desbloquear ni reanudar una selección mensual.
export function assertHistoryMonth(link: Link, expected?: string | null, cutoff?: string) {
  if ((expected ?? null) !== (link.history_month ?? null) || (cutoff !== undefined && cutoff !== link.cutoff)) {
    throw new SyncError("Cambió el alcance de los envíos. Actualiza la vinculación antes de continuar.", 409);
  }
}

function historyPeriod(input: HistoryInput, cutoff: string) {
  if (input.action === "seed") {
    if (input.month !== undefined) throw new SyncError("Usa la preparación mensual para limitar los envíos.", 422);
    return null;
  }
  const { month } = input;
  if (
    typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(month) ||
    month.slice(0, 7) < cutoff.slice(0, 7)
  ) {
    const message = "Selecciona un mes a partir de la fecha de corte.";
    if (input.action === "history-preview") throw new BridgeReadRejection(message, 422, "LC_BRIDGE_INVALID_PERIOD");
    throw new SyncError(message, 422);
  }
  return month;
}

export async function historyRequest(
  db: SupabaseClient, link: Link, input: HistoryInput, userId: string, diagnostics?: BridgeReadDiagnostics,
) {
  const preview = input.action === "history-preview";
  if (!preview && link.state !== "paused") throw new SyncError("Pausa antes de preparar históricos.", 409);
  const month = historyPeriod(input, link.cutoff);
  const args = { p_org: link.org, p_cutoff: link.cutoff, p_month: month };
  const previous = link.history_month ?? null;
  if (!preview) {
    const expected = input.action === "seed-month" && input.historyMonth === undefined ? previous : input.historyMonth;
    assertHistoryMonth(link, expected, input.cutoff);
  }
  // La RPC valida de nuevo el corte, la pausa y el alcance bajo el mismo bloqueo.
  diagnostics?.enter("history-preview");
  const result = preview
    ? await db.rpc("lp_history_preview", args)
    : await db.rpc("lp_prepare_history", { ...args, p_expected_month: previous, p_actor: userId });
  if (result.error?.code === "40001") {
    throw new SyncError("Cambió la cola al preparar el mes. Actualiza la vista previa.", 409);
  }
  if (result.error?.code === "22023") {
    const message = "Revisa la vinculación, el mes seleccionado y la fecha de corte.";
    if (preview && isReadGuard(result.error, "Revisa la vinculación, el mes y el corte")) {
      throw new BridgeReadRejection(message, 409, "LC_BRIDGE_HISTORY_REVIEW_REQUIRED");
    }
    throw new SyncError(message, 409);
  }
  return requireBridgeReadResult(result, diagnostics);
}
