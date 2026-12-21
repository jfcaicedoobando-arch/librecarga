/** Local company for browser/accrual-review.mjs. Only amounts, dates and currencies are projected. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { reviewPair } from "./local-review-pair.mjs";
import { sql } from "./local-docker.mjs";

const items = JSON.parse(readFileSync(0, "utf8")).items;
const batch = process.argv.includes("--batch");
const sample = (batch ? ["MXN"] : ["MXN", "USD"])
  .flatMap((c) =>
    items
      .filter(
        (i) => i.kind === "accrual_cost" && i.cur === c && i.state === "active" &&
          (!batch || i.d.startsWith("2026-04-")),
      )
      .slice(0, c === "MXN" ? 21 : 9),
  )
  .map(({ d, a, cur }, i) => {
    assert.match(d, /^2026-\d{2}-\d{2}$/);
    assert.ok(Number.isFinite(a) && a > 0);
    return { d, a, cur, n: i + 1 };
  });
assert.equal(sample.length, batch ? 5 : 30);
const { company, org, check, cutoff, rpc, count } = await reviewPair(batch ? "batch_" : "review_");
await check("connect", { code: await rpc("lc_issue_code"), cutoff });
const ship = randomUUID(),
  client = randomUUID(),
  vendor = randomUUID();
sql(
  "lc",
  `BEGIN; SET LOCAL ROLE postgres;
  INSERT INTO clientes(id,organization_id,nombre,email) VALUES('${client}','${org}','Cliente','qa@example.test');
  INSERT INTO proveedores(id,organization_id,nombre,categoria,tipo) VALUES('${vendor}','${org}','Proveedor','Logistico','Naviera');
  INSERT INTO embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_cambio_usd)
    VALUES('${ship}','${org}','${client}','ELIMP${Math.floor(10000 + Math.random() * 89999)}','Marítimo','Importación','Confirmado',18.5);
  INSERT INTO conceptos_costo(organization_id,embarque_id,proveedor_id,concepto,monto,moneda,origen,created_at)
    SELECT '${org}','${ship}','${vendor}','Soporte '||n,a,cur::moneda,'manual',d+time '15:00'
    FROM jsonb_to_recordset('${JSON.stringify(sample)}'::jsonb) x(n int,d date,a numeric,cur text);
COMMIT;`,
);
sql(
  "lp",
  `BEGIN;
  INSERT INTO accounts(id,company_id,code,name,type,nature,level,is_affectable,sat_group_code,initial_balance,currency)
    VALUES('${company}_p','${company}','201.01','Provisión','PASIVO','ACREEDORA',3,true,'201.01',0,'MXN'),
          ('${company}_c','${company}','501.01','Costos','COSTOS','DEUDORA',3,true,'501.01',0,'MXN');
  INSERT INTO business_segments(id,company_id,code,name,is_active) VALUES('${company}_s','${company}','M','Marítimo',true);
  INSERT INTO lc_mappings(company_id,key,segment_id) VALUES('${company}','mode:Marítimo','${company}_s');
  INSERT INTO lc_mappings(company_id,key,account_id) VALUES('${company}','role:cost','${company}_c'),
      ('${company}','category:accrual_cost:manual','${company}_c');
COMMIT;`,
);
if (batch) {
  sql("lp", `INSERT INTO lc_mappings(company_id,key,account_id)
    VALUES('${company}','role:accrual_cost','${company}_p')`);
}
await check("seed", { historyMonth: null, cutoff });
await check("resume", { historyMonth: null, cutoff });
for (let i = 0; i < 6 && count() < sample.length; i++) {
  const r = await check("sync");
  assert.equal(r.failed, 0);
}
await check("sync");
await check("pause");
assert.equal(count(), sample.length);
assert.equal(
  sql(
    "lp",
    `SELECT count(*) FROM lc_proposals WHERE company_id='${company}' AND status='pending'`,
  ),
  String(sample.length),
);
console.log(
  sample.length + " costos de muestra recibidos por HTTP. Relación y paridad sintéticas.",
);
