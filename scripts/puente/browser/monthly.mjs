/** Tras accrual-origins.mjs, sobre el par soporte, sin pólizas ni cierre. */
import assert from "node:assert/strict";
import { call,login } from "../local-fixtures.mjs";
import { sql } from "../local-docker.mjs";
import { runLocal } from "./driver.mjs";
import { reviewClose } from "./monthly-review.mjs";

const period = "2026-11-30";
const button = (scope, name) => scope.getByRole("button",{ name, exact:true });
const fingerprint = (org, company) => [
  sql("lc",`SELECT md5(string_agg(q::text,'' ORDER BY id)) FROM lp_outbox q WHERE org='${org}'`),
  sql("lp",`SELECT md5(string_agg(p::text,'' ORDER BY id)) FROM lc_proposals p WHERE company_id='${company}'`),
  sql("lp",`SELECT count(*) FROM polizas WHERE company_id='${company}'`),
];

await runLocal(async open => {
  const [org, company] = sql("lc",
    "SELECT org,company FROM lp_connections WHERE company LIKE 'support_%' AND state='paused' ORDER BY modified_at DESC LIMIT 1"
  ).split("|");
  assert.match(org,/^[a-f0-9-]{36}$/);
  assert.equal(company, "support_"+org.slice(0,12));
  const user = "lc-"+company;
  const session = await login("lc", user);
  const api = (action, options = {}) => call("lc", "/functions/v1/librepaq-sync", {
    method:"POST",token:session.access_token,body:{ org,action,period,...options },
  });
  const count = () => +sql("lp",`SELECT count(*) FROM lc_monthly_snapshots WHERE company_id='${company}'`);
  const before = fingerprint(org,company);
  assert.equal(before[2],"0");
  assert.equal(count(),0);
  assert.equal((await api("share-close")).status,409);
  const preview = await api("reconciliation",{ monthly:true });
  assert.equal(preview.status,200,preview.data?.error);
  assert.equal(preview.data.closing.canShare,false);
  assert.ok(preview.data.closing.sources > preview.data.closing.covered);
  assert.equal(count(),0);
  await reviewClose(open,company,period,false,null);
  assert.equal((await api("resume",{cutoff:"2026-01-01",historyMonth:null})).status,200);
  try {
    const { page, errors, issues, close } = await open("lc",user,"/contabilidad/librepaq",390);
    await page.getByRole("tab", {name:"Conciliación"}).click();
    const response = action => page.waitForResponse(res => {
      if (!res.url().endsWith("/librepaq-sync") || res.request().method()!=="POST") return false;
      const data = res.request().postDataJSON();
      return data.action === action && data.period === period && !data.metric;
    });
    const [read] = await Promise.all([
      response("reconciliation"), page.getByLabel("Saldo al cierre del día").fill("30/11/2026"),
    ]);
    const report = await read.json();
    assert.equal(read.status(),200,report.error);
    const panel = page.getByRole("region",{name:"Cobertura del corte"});
    await panel.getByText("Fin de mes · Revisión pendiente").waitFor();
    assert.ok(await panel.evaluate(el => el.getBoundingClientRect().right <= innerWidth));
    assert.equal(count(),0);
    await button(panel,"Revisar cobertura de origen").click();
    const sources = page.getByRole("region",{name:"Fuentes por verificar"});
    await sources.getByRole("article").first().waitFor();
    if (report.closing.incomplete + report.originPending > 50) {
      await button(sources,"Más orígenes").click();
      await button(sources,"Orígenes anteriores").click();
    }
    await button(page,"Ingresos facturados del mes").click();
    const breakdown = page.getByRole("region", {name:/Auxiliar de LibreCarga/});
    await breakdown.getByText(/Sin correspondencia contable comprobada/).first().waitFor();
    await breakdown.getByRole("link",{name:"Abrir factura"}).first().waitFor();
    const [sent] = await Promise.all([response("share-close"),button(panel,"Compartir corte").click()]);
    const shared = await sent.json();
    assert.equal(sent.status(),200,shared.error);
    assert.equal(shared.closing.stale,false);
    assert.deepEqual(shared.expected,report.expected);
    await panel.getByText(/Último corte compartido/).waitFor();
    assert.equal(count(),1);
    assert.deepEqual(errors,[]);
    assert.deepEqual(issues.filter(([path]) => path.includes("librepaq-sync")),[]);
    await close();
    await reviewClose(open,company,period,true,report.expected);
    const repeated = await api("share-close",{origin:{expected:{cxc:999999}}});
    assert.equal(repeated.status,200);
    assert.deepEqual(repeated.data.expected,report.expected);
    assert.equal(count(),1);
    assert.deepEqual(fingerprint(org,company),before);
    console.log("Corte compartido dos veces, un registro, cero pólizas, cola y propuestas intactas.", report.closing.sources, "fuentes.");
  } finally {
    assert.equal((await api("pause")).status,200);
  }
});
