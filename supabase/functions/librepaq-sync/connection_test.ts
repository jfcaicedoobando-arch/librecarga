import { strict as assert } from "node:assert";
import { finishConnection, type Link, recoverConnection, type SupabaseClient, SyncError } from "./client.ts";

const link: Link = {
  org: "a", company: "b", state: "connecting", requested_cutoff: "2026-01-01", cutoff: "2026-12-01",
  history_month: null, rfc: "PCM010101AA1", modified_at: "2026-12-22", credential: "fixture", revision: 4,
  suspended: false, remote_suspended: false, cursor_seq: 0, recovery_id: "recover", conciliacion_2027: true,
};

function fixture(options: { rows?: unknown; error?: boolean; stale?: boolean; current?: Link } = {}) {
  const writes: Record<string, unknown>[] = [];
  const conditions = new Map<string, unknown>();
  const db = {
    from(table: string) {
      return {
        select() { return this; },
        update(row: Record<string, unknown>) {
          assert.equal(table, "lp_connections");
          writes.push(row);
          return this;
        },
        eq(key: string, value: unknown) { conditions.set(key, value); return this; },
        is(key: string, value: unknown) { return this.eq(key, value); },
        limit(n: number) {
          assert.equal(table, "lp_outbox");
          assert.equal(conditions.get("org"), link.org);
          assert.equal(conditions.size, 1);
          assert.equal(n, 1);
          return { data: "rows" in options ? options.rows : [], error: options.error };
        },
        single() { return { data: options.current ?? { org: link.org }, error: options.stale }; },
      };
    },
  } as unknown as SupabaseClient;
  return { db, conditions, writes };
}

const finish = (db: SupabaseClient, overrides: Partial<Link> = {}) =>
  finishConnection(db, { ...link, ...overrides }, "b", link.rfc, "2026-01-01");

Deno.test("el piloto vacío queda en pausa con el corte solicitado y sin reconstrucción automática", async () => {
  const { db, conditions, writes } = fixture();
  await finish(db);
  assert.deepEqual(writes, [{
    state: "paused", company: "b", cutoff: "2026-01-01", requested_cutoff: null, rfc: link.rfc, recovery_id: null,
  }]);
  for (const key of ["org", "state", "modified_at", "revision", "conciliacion_2027", "recovery_id",
    "requested_cutoff", "history_month"] as const) {
    assert.equal(conditions.get(key), link[key]);
  }
});

Deno.test("el historial de cualquier estado, una revisión mensual o un vínculo fuera del piloto conservan la recuperación", async () => {
  for (const overrides of [{}, { history_month: "2026-11-01" }, { conciliacion_2027: false }, { company: null }]) {
    const { db, writes } = fixture({ rows: Object.keys(overrides).length ? [] : [{ id: "delivered" }] });
    await finish(db, overrides);
    assert.equal(writes[0].state, "paused");
    assert.equal("recovery_id" in writes[0], false);
  }
});

Deno.test("una lectura incompleta, otra empresa o una revisión obsoleta no confirman el enlace", async () => {
  for (const options of [{ error: true }, { rows: null }]) {
    const { db, writes } = fixture(options);
    await assert.rejects(finish(db), SyncError);
    assert.equal(writes.length, 0);
  }
  const { db, writes } = fixture();
  await assert.rejects(finish(db, { company: "another" }), SyncError);
  assert.equal(writes.length, 0);
  await assert.rejects(finish(fixture({ stale: true }).db), SyncError);
});

Deno.test("recuperar requiere el intento pendiente de la misma empresa y el corte exacto", async () => {
  for (const overrides of [{ conciliacion_2027: false }, { state: "paused" }, { company: null },
    { org: "other" }, { requested_cutoff: "2026-11-01" }, { cutoff: "2025-12-01" }]) {
    const { db, writes } = fixture({ current: { ...link, ...overrides } });
    await assert.rejects(recoverConnection(db, link.org, "2026-01-01"), { status: 409 });
    assert.equal(writes.length, 0);
  }
});
