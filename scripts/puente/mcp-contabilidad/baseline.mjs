// E0. Ejecutar en un par de instalaciones vacías del laboratorio después de local-fixtures.
import assert from "node:assert/strict";
import { sql } from "../local-docker.mjs";
import { runLocal } from "../browser/driver.mjs";
import { startEdge } from "./edge.mjs";
import { base, reference, repeatFreight, uid } from "./fixtures.mjs";
import { setup, route } from "./lab.mjs";
import { baseline, connect, keyFor } from "./client.mjs";

const session = await setup();
const state = { salidas: 0 };
const mcp = await startEdge(state, true);
try {
  assert.equal(sql("lp", "select count(*) from polizas where id in ('T1','G1','G3')"), "0");
  sql("lp", "BEGIN;" + base() + "COMMIT;");
  const key = await keyFor(session.lp);
  const client = await connect(mcp.port, key.secret);
  const full = await connect(mcp.port, (await keyFor(session.lp, "prepare")).secret);
  assert.deepEqual(client.tools.map((t) => t.name).sort(), [...baseline].sort());
  assert.equal(full.tools.length, 17);
  console.log("Catálogos", client.tools.length, full.tools.length);
  for (const dataset of ["M0", "M1"]) {
    const expected = reference(dataset);
    if (dataset === "M1") sql("lp", "BEGIN;" + repeatFreight() + "COMMIT;");
    const [n, total, cash, result] = sql(
      "lp",
      `select count(*) filter(where p.periodo=11),
       100*sum(cargo) filter(where p.periodo=11),100*sum(cargo-abono) filter(where a.id='cash'),
       100*sum(abono-cargo) filter(where a.type in ('GASTOS','INGRESOS'))
       from polizas p join poliza_movements m on m.poliza_id=p.id join accounts a on a.id=m.account_id
       where p.review_status='APROBADA'`,
    )
      .split("|")
      .map(Number);
    assert.deepEqual([n, total, cash, result], [expected.lines, expected.side, expected.cash, expected.profit]);
    const file = await client.read("lp_expediente_poliza", { journalId: "G1" });
    assert.equal(file.journals[0].journalId, "G1");
    assert.equal(file.documents[0].uuid, uid(3));
    console.log(dataset, { n, total, cash, result });
    if (dataset === "M0")
      await runLocal(async (open) => {
        const s = await open("lp", "lp-owner", route(file.journals[0].url));
        try {
          await s.page.getByText("Flete de noviembre", { exact: false }).first().waitFor();
          assert.deepEqual(s.errors, []);
          await s.page.screenshot({ path: "test-results/puente-browser/E0.png" });
          console.log("Chromium", s.page.url());
        } catch (e) {
          console.error((await s.page.locator("body").innerText()).slice(-780), s.issues, s.errors);
          throw e;
        } finally {
          await s.close();
        }
      });
  }
  assert.equal(state.salidas, 0);
} finally {
  mcp.stop();
}
