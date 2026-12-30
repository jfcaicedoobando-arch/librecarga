import assert from "node:assert/strict";
import { edge } from "../rep/runtime.mjs";
import { connect } from "./client.mjs";
import { record } from "./scenario.mjs";
import { uid, org, json } from "./fixtures.mjs";

export function queue(rows) {
  return rows
    .map(
      ([n, date, version = 1, status = "queued", invoice = 1]) =>
        `INSERT INTO lp_outbox(id,org,kind,source,version,payload,status,created_at,next_attempt) OVERRIDING SYSTEM VALUE
      VALUES('${uid(n)}','${org}','sale','${uid(n + 5000)}',${version},${json({ date, uuid: uid(invoice), currency: "MXN" })},'${status}',
        '2026-11-20','2026-12-01');`,
    )
    .join("");
}
export async function withOrigin(t, fn) {
  const app = await edge("mcp-librecarga", null, t.app.stats);
  try {
    const c = await connect(app.port, t.g.lc.token, record(t.report, "lc"));
    assert.ok(c.tools.some((tool) => tool.name === "lc_estado_envios"));
    await fn(async (month, offset = 0) => {
      const day = "2026-" + String(month).padStart(2, "0") + "-";
      const query = { inicio: day + "01", fin: day + new Date(Date.UTC(2026, month, 0)).getUTCDate(), offset };
      const r = await c.read("lc_estado_envios", query);
      assert.equal(r.estado, "paused");
      assert.equal(r.suspendido, false);
      return r;
    });
  } finally {
    app.stop();
  }
}
