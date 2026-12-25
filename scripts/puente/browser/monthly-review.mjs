/** Se invoca desde runLocal antes y después de compartir el corte de la muestra sin contabilizar. */
import assert from "node:assert/strict";
import { sql } from "../local-docker.mjs";
import { url } from "./apps.mjs";

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const region = (scope, name) => scope.getByRole("region", { name, exact: true });
const compact = (text) => text.replace(/\s+/g, " ").trim();
const money = (n) => n == null ? "N/D" : compact(new Intl.NumberFormat("es-MX", {
  style: "currency", currency: "MXN", currencyDisplay: "code",
}).format(n));

async function checkTable(page, report, expected) {
  const table = page.getByRole("table", { name: "Comparación de saldos" });
  assert.equal(await table.locator("tr[data-metric]").count(), 5);
  for (const metric of ["cxc", "cxp", "banks", "revenue", "costs"]) {
    const cells = table.locator('tr[data-metric="' + metric + '"] td');
    const left = expected?.[metric] ?? null;
    const right = report.coverage.unmapped.includes(metric) ? null : report.actual[metric];
    const delta = left == null || right == null ? null : (Math.round(100 * left) - Math.round(100 * right)) / 100;
    assert.equal(report.origin?.expected?.[metric] ?? null, left);
    assert.equal(report.difference?.[metric] ?? null, delta);
    assert.deepEqual((await cells.allInnerTexts()).map(compact), [left, right, delta].map(money), metric);
  }
}

async function checkIssues(page, company, period, count) {
  await button(page, "Ver pendientes de cierre").click();
  const details = region(page, "Pendientes de cierre");
  const known = new Set(sql("lp", `SELECT event_id FROM lc_closing_exceptions WHERE company_id='${company}'
    AND day<='${period}'`).split(/\r?\n/));
  assert.equal(known.size, count);
  const seen = new Set();
  let total = 0;
  for (let offset = 0; offset < count; offset += 50) {
    const rows = details.getByRole("listitem");
    await rows.first().waitFor();
    if (count > 50) {
      await details.getByText("Página " + (1 + offset / 50), { exact: true }).waitFor();
    }
    assert.equal(await rows.count(), Math.min(count - offset, 50));
    total += await rows.count();
    const links = await details.getByRole("link", { name: "Abrir en LibreCarga" })
      .evaluateAll((nodes) => nodes.map((node) => node.href));
    for (const href of links) {
      const link = new URL(href);
      const id = link.searchParams.get("evento");
      assert.equal(link.origin, url("lc"));
      assert.equal(link.pathname, "/contabilidad/librepaq");
      assert.ok(known.has(id) && !seen.has(id), "Enlace ajeno o repetido en el desglose");
      seen.add(id);
    }
    if (total < count) await button(details, "Siguiente").click();
  }
  assert.equal(total, count);
  assert.equal(seen.size, count);
  assert.equal(await button(details, "Ver póliza").count(), 0);
}

export async function reviewClose(open, company, period, shared, expected) {
  assert.match(company, /^support_[0-9a-f]{8}-[0-9a-f]{3}$/);
  assert.match(period, /^\d{4}-\d{2}-\d{2}$/);
  const ledger = () => sql("lp", `SELECT count(*) FROM polizas WHERE company_id='${company}'`);
  assert.equal(ledger(), "0");
  const { page, errors, api, close } = await open("lp", "lp-" + company, "/integraciones/librecarga");
  try {
    await button(page, "Conciliación").click();
    const field = page.getByLabel("Fecha de corte", { exact: true });
    const samePeriod = await field.inputValue() === period;
    const [response] = await Promise.all([
      page.waitForResponse((r) => new URL(r.url()).pathname === "/rest/v1/rpc/lc_monthly_close" &&
        r.request().postDataJSON()?.p_period === period),
      samePeriod ? button(page, "Actualizar conciliación").click() : field.fill(period),
    ]);
    assert.equal(response.status(), 200);
    const report = await response.json();
    assert.equal(report.period, period);
    assert.equal(!!report.origin, shared);
    const state = region(page, "Estado de la conciliación");
    await state.getByText(new RegExp("Periodo .*" + period)).waitFor();
    const text = compact(await state.innerText());
    assert.ok(!text.includes("Saldos coincidentes"));
    assert.ok(text.includes(report.closed ? "Periodo cerrado" : "Periodo abierto"));
    if (shared) {
      const { sources, covered, unacknowledged, incomplete } = report.origin;
      assert.ok(sources > 0 && covered < sources);
      assert.ok(text.includes(covered + " de " + sources + " fuentes"));
      assert.ok(text.includes(unacknowledged + " sin acuse"));
      assert.ok(text.includes(incomplete + " incompletas"));
      assert.match(text, /Generado en LibreCarga/);
    } else {
      assert.match(text, /Sin corte compartido/);
    }
    const { pending, blocked, rejected, unmapped } = report.coverage;
    assert.ok(blocked > 0 && unmapped.length > 0);
    assert.ok(text.includes(pending + " pendientes") && text.includes(blocked + " bloqueadas"));
    await checkTable(page, report, shared ? expected : null);
    await button(page, "Bancos").click();
    const bank = region(page, "Auxiliar de LibrePaq · Bancos");
    await bank.locator("ul").waitFor({ state: "attached" });
    assert.equal(await button(bank, "Ver póliza").count(), 0);
    await checkIssues(page, company, period, pending + blocked + rejected);
    await button(page, "Ir a excepciones").click();
    await page.locator("li[data-exception]").first().waitFor();
    assert.equal(ledger(), "0");
    assert.equal(api.some(([, path]) => /\/rpc\/lc_review(_batch)?$/.test(path)), false);
    assert.deepEqual(errors, []);
    console.log("Conciliación LibrePaq", period, shared ? "con corte" : "sin corte",
      pending + blocked + rejected, "pendientes comprobados sin contabilizar.");
  } finally {
    await close();
  }
}
