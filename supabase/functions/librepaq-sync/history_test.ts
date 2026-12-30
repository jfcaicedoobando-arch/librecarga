import { strict as assert } from "node:assert";
import { type Link, type SupabaseClient, SyncError } from "./client.ts";
import { assertHistoryMonth, historyRequest as request } from "./history.ts";
import { startBridgeReadDiagnostics, syncErrorBody } from "./readDiagnostics.ts";

const link: Link = {
  org: "org1", company: "company1", rfc: "XAXX010101000", cutoff: "2026-01-22",
  credential: "", modified_at: "", state: "paused", revision: 0,
  suspended: false, remote_suspended: false, cursor_seq: 0,
};
const month = "2026-01-01";
const monthly = { ...link, history_month: month };
const historyRequest = (db: SupabaseClient, current: Link, input: Parameters<typeof request>[2]) =>
  request(db, current, input, "actor");

function client(error?: { code: string; message?: string }) {
  const calls: unknown[] = [];
  const db = {
    rpc(name: string, args: unknown) {
      calls.push([name, args]);
      return { data: { total: 4 }, error };
    },
  } as unknown as SupabaseClient;
  return { db, calls };
}

Deno.test("permite revisar el mes parcial de corte sin cambiar la cola ni la conexión", async () => {
  const { db, calls } = client();
  for (const state of ["paused", "active"]) {
    assert.deepEqual(await historyRequest(db, { ...link, state }, { action: "history-preview", month }), { total: 4 });
    assert.deepEqual(calls.pop(), ["lp_history_preview", { p_org: "org1", p_cutoff: "2026-01-22", p_month: month }]);
    assert.equal(calls.length, 0);
  }
});

Deno.test("rechaza periodos inválidos y no convierte una solicitud incompleta en carga completa", async () => {
  const { db, calls } = client();
  for (const action of ["history-preview", "seed-month"]) {
    for (const badMonth of [undefined, "2026-01", "2026-01-22", "2025-12-01", "2026-00-01", "2026-13-01"]) {
      await assert.rejects(historyRequest(db, link, { action, month: badMonth }), { status: 422 });
    }
  }
  await assert.rejects(historyRequest(db, link, { action: "seed", month }), { status: 422 });
  await assert.rejects(historyRequest(db, { ...link, state: "active" }, { action: "seed-month", month }), { status: 409 });
  assert.deepEqual(calls, []);
});

Deno.test("la vista historica identifica su rechazo conocido y conserva fallas tecnicas", async () => {
  const input = { action: "history-preview", month };
  const guard = client({ code: "22023", message: "Revisa la vinculación, el mes y el corte" });
  await assert.rejects(historyRequest(guard.db, link, input), {
    status: 409, code: "LC_BRIDGE_HISTORY_REVIEW_REQUIRED",
  });
  await assert.rejects(historyRequest(client().db, link, { ...input, month: undefined }), {
    status: 422, code: "LC_BRIDGE_INVALID_PERIOD",
  });
  await assert.rejects(historyRequest(client({ code: "22023", message: "otro parámetro" }).db, link, input),
    (error: unknown) => error instanceof SyncError && error.status === 409 && !("code" in error));

  const failed = client({ code: "57014", message: "resultado privado de una consulta" });
  const diagnostics = startBridgeReadDiagnostics(input.action)!;
  await assert.rejects(request(failed.db, link, input, "actor", diagnostics), (error: unknown) => {
    assert(error instanceof SyncError);
    assert.equal(error.status, 503);
    assert.deepEqual(syncErrorBody(error), { error: "No se pudo consultar la integración." });
    return true;
  });
  assert.deepEqual(diagnostics.context(), { action: "history-preview", phase: "history-preview", technical_code: "57014" });
  assert.deepEqual(failed.calls, [["lp_history_preview", { p_org: "org1", p_cutoff: "2026-01-22", p_month: month }]]);
});

Deno.test("el alcance enviado al preparar se comprueba también en la transacción", async () => {
  const { db, calls } = client();
  await historyRequest(db, link, { action: "seed-month", month });
  await historyRequest(db, monthly, { action: "seed-month", month: "2026-02-01", historyMonth: month });
  await historyRequest(db, monthly, { action: "seed", historyMonth: month });
  await historyRequest(db, link, { action: "seed" });
  const prepare = (current: string | null, previous: string | null) =>
    ["lp_prepare_history", { p_org: "org1", p_cutoff: link.cutoff, p_month: current, p_expected_month: previous, p_actor: "actor" }];
  assert.deepEqual(calls, [prepare(month, null), prepare("2026-02-01", month), prepare(null, month), prepare(null, null)]);
});

Deno.test("una pantalla antigua no quita el límite mensual ni reanuda otro lote", async () => {
  const { db, calls } = client();
  assertHistoryMonth(link);
  assertHistoryMonth(monthly, month);
  assert.throws(() => assertHistoryMonth(monthly, month, "2025-01-01"), { status: 409 });
  for (const historyMonth of [undefined, null, "2026-02-01"]) {
    assert.throws(() => assertHistoryMonth(monthly, historyMonth), { status: 409 });
    await assert.rejects(historyRequest(db, monthly, { action: "seed", historyMonth }), { status: 409 });
  }
  assert.deepEqual(calls, []);
  for (const [code, status] of [["22023", 409], ["40001", 409], ["50000", 503]] as const) {
    await assert.rejects(historyRequest(client({ code }).db, link, { action: "seed-month", month }), { status });
  }
});
