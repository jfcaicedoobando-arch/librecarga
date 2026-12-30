import { strict as assert } from "node:assert";
import { closingRequest } from "./closing.ts";
import { type Link, type SupabaseClient, SyncError } from "./client.ts";
import { startBridgeReadDiagnostics, syncErrorBody } from "./readDiagnostics.ts";

const period = "2025-02-28";
const cutoff = "2025-01-01";
const source = "714fd9f3-9d67-4358-8037-c81b51f6c74e";
const dummy = { org: "org", state: "active", cutoff, suspended: false, remote_suspended: false } as Link;
const expected = { cxc: 0, cxp: 11, revenue: 5.68, costs: 10, banks: null };
const summary = {
  sources: 4, covered: 2, unacknowledged: 1, incomplete: 1,
  asOf: "2025-02-28T23:00:00.123Z", expected, cutoff,
};
const destination = {
  actual: expected, period, cutoff, closed: true, yearClosed: false, origin: null,
  coverage: { pending: 2, blocked: 1, rejected: 1, approved: 4, linked: 0, unmapped: ["banks"] },
};
const db = (data: unknown, error: { code: string; message: string } | null = null) =>
  ({ rpc: () => ({ data, error }) }) as unknown as SupabaseClient;
const denied = (status: number) => (error: unknown) => error instanceof SyncError && error.status === status;

Deno.test("la consulta mensual no comparte datos y detecta un corte anterior", async () => {
  const result = await closingRequest(db(summary), dummy, { action: "reconciliation", period }, async (_, path, body) => {
    assert.equal(path, "reconciliation");
    assert.deepEqual(body, { period, monthly: true });
    return { ...destination, origin: { ...summary, expected: { ...expected, costs: 11 } } };
  });
  assert.equal(result.closing.stale, true);
  assert.equal(result.closing.closed, true);
  assert.equal(result.originPending, 1);
  assert.equal(result.actual.banks, null);
});

Deno.test("solo el guard conocido del corte devuelve el codigo esperado en las lecturas", async () => {
  const send = async () => { throw Error("No debe consultar LibrePaq tras el rechazo local"); };
  const guard = { code: "22023", message: "Verifica la vinculación, el corte y la fecha de conciliación" };
  for (const action of ["reconciliation", "closing-detail"]) {
    const input = { action, period, metric: "banks" };
    await assert.rejects(closingRequest(db(null, guard), dummy, input, send), {
      status: 409, code: "LC_BRIDGE_CLOSING_REVIEW_REQUIRED",
    });
    await assert.rejects(closingRequest(db(null), dummy, { ...input, period: "2025-02-29" }, send), {
      status: 422, code: "LC_BRIDGE_INVALID_PERIOD",
    });
  }
  await assert.rejects(() => closingRequest(db(null, guard), dummy, { action: "share-close", period }, send), denied(503));
});

Deno.test("conserva el 503 del cierre y registra solo la fase y el codigo tecnico seguro", async () => {
  const diagnostics = startBridgeReadDiagnostics("reconciliation")!;
  const send = async () => { throw Error("No debe consultar LibrePaq tras el fallo local"); };
  const privateDetail = "detalle no reconocido del servidor";
  await assert.rejects(
    closingRequest(db(null, { code: "22023", message: privateDetail }), dummy, { action: "reconciliation", period }, send, diagnostics),
    (error: unknown) => {
      assert(error instanceof SyncError);
      assert.equal(error.status, 503);
      assert.deepEqual(syncErrorBody(error), { error: "No se pudo consultar la integración." });
      return true;
    },
  );
  assert.deepEqual(diagnostics.context(), { action: "reconciliation", phase: "closing-summary", technical_code: "22023" });
});

Deno.test("compartir obtiene los importes de PostgreSQL y no reenvía extras ni reemplazos del navegador", async () => {
  const input = { action: "share-close", period, org: "otra", expected: { banks: 2000 }, origin: { count: 13 } };
  const privateData = { ...summary, expected: { ...expected, accounts: ["privada"] }, xml: "privado" };
  await closingRequest(db(privateData), dummy, input, async (_, _path, body) => {
    assert.deepEqual(body, { monthly: true, period, origin: { ...summary, org: "org", period } });
    return { ...destination, origin: summary };
  });
  await assert.rejects(closingRequest(db(summary), dummy, input, async () => destination), denied(409));
});

Deno.test("pausa, periodo imposible, cobertura incoherente y respuesta antigua no autorizan compartir", async () => {
  const share = { action: "share-close", period };
  const send = async () => { throw Error("No debe enviar"); };
  for (const values of [{ state: "paused" }, { remote_suspended: true }, { suspended: true }]) {
    await assert.rejects(closingRequest(db(summary), { ...dummy, ...values }, share, send), denied(409));
  }
  for (const day of ["2024-12-31", "2025-02-29", "2999-01-01", undefined]) {
    await assert.rejects(closingRequest(db(summary), dummy, { ...share, period: day }, send), denied(422));
  }
  for (const data of [{ ...summary, sources: 0 }, { ...summary, expected: {} }, { ...summary, cutoff: period }]) {
    await assert.rejects(closingRequest(db(data), dummy, share, send), denied(409));
  }
  await assert.rejects(closingRequest(db(summary), dummy, share, async () => expected), denied(409));
  const read = await closingRequest(db(summary), dummy, { action: "reconciliation", period }, async () => expected);
  assert.deepEqual(read, { actual: expected, expected, originPending: 1 });
});

Deno.test("el auxiliar solo coteja claves del servidor y no inventa un asiento por saldo de cartera", async () => {
  const details = { action: "closing-detail", period, metric: "costs" };
  const first = { kind: "purchase", source };
  const data = { rows: [{ ...first, value: 8 }, { kind: "purchase_credit", source: "desconocido" }] };
  const sent = async (_link: Link, _path: string, body?: unknown) => {
    assert.deepEqual(body, { monthly: true, period, metric: "costs", sources: [first] });
    return { rows: [{ ...first, amount: 7.99, polizas: ["uno"] }] };
  };
  const result = await closingRequest(db(data), dummy, details, sent);
  assert.equal(result.rows[0].ledger.amount, 7.99);
  assert.equal(result.rows[1].ledger, null);
  for (const metric of ["banks", "cxc", "cxp", "missing"]) {
    assert.deepEqual(await closingRequest(db(data), dummy, { ...details, metric }, sent), data);
  }
  for (const invalid of [{ page: -1 }, { page: 1.2 }, { metric: "otro" }]) {
    await assert.rejects(closingRequest(db(data), dummy, { ...details, ...invalid }, sent), denied(422));
  }
});
