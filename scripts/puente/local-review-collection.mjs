import { assertPosting } from "./local-posting.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { call, fixture, login } from "./local-fixtures.mjs";
import { jwt } from "./local-config.mjs";
import { docker, net, paq, sql } from "./local-docker.mjs";
const phase = process.argv[2];
assert.ok(["receipt", "rep", "cancel"].includes(phase));
assert.equal(docker(["network", "inspect", "--format", "{{.Internal}}", net]).stdout.trim(), "true");
const { org, company } = fixture;
const [lc, lp] = await Promise.all([login("lc", "lc-admin"), login("lp", "lp-contador")]);
const bank = "83380000-0000-4000-8000-000000000731";
const payment = sql(
  "lc",
  "SELECT id FROM public.pagos_factura WHERE organization_id='" + org +
    "' AND client_request_id='83380000-0000-4000-8000-000000000732'",
);
const statement = sql(
  "lc",
  "SELECT id FROM public.bbva_movimientos WHERE organization_id='" + org + "' AND cuenta_bancaria_id='" + bank +
    "' AND origen='estado_cuenta' AND abono=58 AND deleted_at IS NULL",
);
for (const id of [payment, statement]) assert.match(id, /^[0-9a-f-]{36}$/);
sql(
  "lp",
  `INSERT INTO public.accounts(id,company_id,code,name,type,nature,level,is_affectable,sat_group_code)
  VALUES ('pc_collection_bank','${company}','102-01-001','BBVA MXN','ACTIVO','DEUDORA',3,true,'102.01'),
    ('pc_collection_clearing','${company}','110-01-991','Enlace de cobros PUE','ACTIVO','DEUDORA',3,true,'110.01'),
    ('pc_collection_tax','${company}','208-01-001','IVA trasladado cobrado','PASIVO','ACREEDORA',3,true,'208.01'),
    ('pc_collection_unknown','${company}','205-01-001','Cobros por aplicar','PASIVO','ACREEDORA',3,true,'205.01')
  ON CONFLICT DO NOTHING;
  INSERT INTO public.lc_mappings(company_id,key,account_id) VALUES
    ('${company}','bank:${bank}','pc_collection_bank'),
    ('${company}','clearing:receipt','pc_collection_clearing'),
    ('${company}','role:unapplied_receipt','pc_collection_unknown')
  ON CONFLICT DO NOTHING;`,
);
async function edge(action, period = "2026-11-30") {
  const response = await call("lc", "/functions/v1/librepaq-sync", {
    method: "POST",
    token: lc.access_token,
    body: { org, action, period },
  });
  assert.equal(response.status, 200);
  return response.data;
}
async function approve(kind, source) {
  const event = JSON.parse(
    sql(
      "lp",
      `SELECT json_build_object('id',id,'status',status,'reason',reason) FROM public.lc_proposals
     WHERE company_id='${company}' AND kind='${kind}' AND source='${source}' ORDER BY version DESC LIMIT 1`,
    ),
  );
  if (event.status !== "approved") {
    assert.equal(event.status, "pending", kind + " " + event.reason);
    assertPosting(event.id, null);
    const result = spawnSync("bun", ["tests/librecarga-cobro-e2e.ts"], {
      cwd: paq,
      encoding: "utf8",
      windowsHide: true,
      timeout: 90000,
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        TEMP: process.env.TEMP,
        USERPROFILE: process.env.USERPROFILE,
        LP_BRIDGE_E2E_TOKEN: lp.access_token,
        LP_BRIDGE_E2E_KEY: jwt("anon"),
        LP_BRIDGE_EVENT: event.id,
      },
    });
    if (result.status !== 0) {
      throw Error(
        "Revisión: " + String(result.error ?? result.stderr).replaceAll(lp.access_token, "[JWT]").slice(-1350),
      );
    }
  }
  await edge("sync");
  if (phase !== "cancel") {
    assertPosting(event.id, kind === "rep" ? 8 : 58, kind === "receipt" ? 1 : 0);
    await edge("sync");
    assertPosting(event.id, kind === "rep" ? 8 : 58, kind === "receipt" ? 1 : 0);
  }
  assert.equal(sql("lc", "SELECT status FROM public.lp_outbox WHERE id='" + event.id + "'"), "approved");
}
if (phase === "receipt") {
  assert.equal(
    sql(
      "lp",
      "SELECT status FROM public.lc_proposals WHERE kind='rep' AND source='" + payment +
        "' ORDER BY version DESC LIMIT 1",
    ),
    "blocked",
  );
  await approve("receipt", payment);
} else if (phase === "rep") {
  await approve("rep", payment);
} else {
  await approve("rep", payment);
  await approve("receipt", payment);
  await approve("receipt", "bank:" + statement);
}
const totals = await edge("reconciliation");
assert.equal(totals.actual.banks, 58);
assert.equal(totals.actual.cxc, phase === "cancel" ? 116 : 58);
assert.deepEqual(totals.actual, totals.expected);
const amount = (acct) =>
  Number(
    sql(
      "lp",
      "SELECT coalesce(sum(m.abono-m.cargo),0) FROM public.poliza_movements m JOIN public.polizas p ON p.id=m.poliza_id WHERE p.company_id='" +
        company + "' AND p.ejercicio=2026 AND p.periodo=11 AND m.account_id='" + acct + "'",
    ),
  );
assert.equal(amount("pc_collection_tax"), phase === "rep" ? 8 : 0);
assert.equal(amount("pc_ui_iva_pendiente"), phase === "rep" ? 8 : 16);
assert.equal(amount("pc_collection_unknown"), phase === "cancel" ? 58 : 0);
console.log(
  phase,
  totals.actual,
  "IVA cobrado",
  amount("pc_collection_tax"),
  "por aplicar",
  amount("pc_collection_unknown"),
);
if (phase === "cancel") {
  for (const [day, cxc, banks] of [[10, 116, 0], [11, 58, 58], [13, 58, 58], [16, 116, 58]]) {
    const report = await edge("reconciliation", "2026-11-" + day);
    assert.deepEqual(report.actual, report.expected);
    assert.deepEqual(report.actual, { cxc, banks, cxp: 0, costs: 0, revenue: 100 });
  }
  console.log("Cuatro cortes al centavo para la factura, el cobro, el REP y su cancelación.");
}
