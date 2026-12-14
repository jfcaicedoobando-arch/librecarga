import assert from "node:assert/strict";
import { sql } from "./local-docker.mjs";
import { fixture } from "./local-fixtures.mjs";

// El saldo de una cuenta podría cuadrar incluso con asientos dobles o compensados.
// Consultar también cada póliza por su clave idempotente, antes y después del acuse.
export function assertPosting(event, expected, bank = 0) {
  assert.match(event, /^[a-f0-9-]{36}$/);
  const result = JSON.parse(sql("lp", `
    WITH entries AS (
      SELECT p.id, p.company_id, count(m.poliza_id) AS renglones,
        sum(m.cargo) AS debe, sum(m.abono) AS haber,
        count(*) FILTER (WHERE m.account_id = 'pc_collection_bank') AS bancos
      FROM public.polizas p
      LEFT JOIN public.poliza_movements m ON m.poliza_id = p.id
      WHERE p.system_job_key = 'LIBRECARGA:${event}'
      GROUP BY p.id, p.company_id
    )
    SELECT coalesce(jsonb_agg(to_jsonb(entries)), '[]'::jsonb) FROM entries`));
  if (expected === null) {
    assert.deepEqual(result, [], "Una propuesta pendiente ya afectó la contabilidad");
    return;
  }
  assert.equal(result.length, 1, "Debe existir una sola póliza por evento");
  const row = result[0];
  assert.equal(row.company_id, fixture.company);
  assert.ok(row.renglones >= 2);
  assert.equal(row.debe, expected);
  assert.equal(row.haber, expected);
  assert.equal(row.bancos, bank);
  assert.equal(sql("lc", "SELECT poliza_id FROM public.lp_outbox WHERE status='approved' AND id='" + event + "'"), row.id);
}
