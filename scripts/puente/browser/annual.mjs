/** Después de local-history-http.mjs y local-monthly.mjs, con las dos apps compiladas. */
import assert from "node:assert/strict";
import { runLocal } from "./driver.mjs";
import { url } from "./apps.mjs";
import { sql } from "../local-docker.mjs";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const region = (page, name) => page.getByRole("region", { name, exact: true });
const compact = (text) => text.replace(/\s+/g, " ").trim();
const pesos = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", currencyDisplay: "code" });
const display = (n) => n == null ? "N/D" : compact(pesos.format(n));

function revisions(company, org) {
  const read = (key, tables) => sql(key, ["BEGIN READ ONLY",
    ...tables.map((from) => "SELECT count(*),coalesce(sum(xmin::text::bigint),0) FROM " + from),
    "COMMIT",
  ].join(";"));
  return [
    read("lc", ["lp_connections", "lp_outbox"].map((t) => `${t} WHERE org='${org}'`)),
    read("lp", [
      ...["lc_links", "lc_monthly_snapshots", "lc_proposals", "polizas", "cfdi_documents"]
        .map((t) => `${t} WHERE company_id='${company}'`),
      `poliza_movements WHERE poliza_id IN (SELECT id FROM polizas WHERE company_id='${company}')`,
    ]),
  ];
}

async function read(page, company, period, name, action) {
  const [reply] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === "/rest/v1/rpc/" + name &&
      r.request().method() === "POST" && r.request().postDataJSON().p_period === period),
    action(),
  ]);
  assert.equal(reply.status(), 200, name + " " + period);
  assert.equal(reply.request().postDataJSON().p_company, company);
  return reply.json();
}

async function checkReport(page, period, { origin, actual, coverage, difference, closed, yearClosed }) {
  assert.equal(origin.period, period);
  const state = region(page, "Estado de la conciliación");
  await state.getByText(new RegExp("Periodo .*" + period)).waitFor();
  const text = compact(await state.innerText());
  const { covered, sources, unacknowledged, incomplete } = origin;
  const { approved, linked, pending, blocked, rejected, unmapped } = coverage;
  for (const part of [
    closed ? "Periodo cerrado" : "Periodo abierto", yearClosed ? "Ejercicio cerrado" : "Ejercicio abierto",
    `${covered} de ${sources} fuentes aprobadas o vinculadas · ${unacknowledged} sin acuse · ${incomplete} incompletas`,
    `En LibrePaq · ${approved} aprobadas · ${linked} vinculadas · ${pending} pendientes · ${blocked} bloqueadas · ${rejected} rechazadas`,
  ]) assert.ok(text.includes(part), period + " · " + part);
  assert.equal(sources, covered + unacknowledged + incomplete);
  assert.ok(!text.includes("Saldos coincidentes"), "La muestra no tiene todas las cuentas");
  const rows = await page.locator("tr[data-metric]").evaluateAll((els) =>
    Object.fromEntries(els.map((el) => [el.dataset.metric, Array.from(el.querySelectorAll("td"), (td) => td.innerText)])));
  for (const key of ["cxc", "cxp", "banks", "revenue", "costs"]) {
    const left = origin.expected[key], right = unmapped.includes(key) ? null : actual[key];
    assert.deepEqual(rows[key].map(compact), [left, right, difference[key]].map(display), period + " · " + key);
  }
}

async function journal(page, company, period) {
  const detail = await read(page, company, period, "lc_monthly_detail", () => button(page, "Ingresos").click());
  assert.equal(detail.rows.length, 1, "Se espera una póliza de ingreso por mes en la muestra");
  const [line] = detail.rows;
  assert.equal(line.day.slice(0, 7), period.slice(0, 7));
  assert.ok(line.day <= period);
  const auxiliary = region(page, "Auxiliar de LibrePaq · Ingresos");
  await auxiliary.getByRole("heading", { name: "Auxiliar de LibrePaq · Ingresos · " + period }).waitFor();
  await auxiliary.getByText(new RegExp("^" + line.day)).waitFor();
  assert.ok(compact(await auxiliary.innerText()).includes(display(line.amount)));
  await button(auxiliary, "Ver póliza").click();
  const panel = region(page, "Desglose de póliza");
  const folio = Number(period.slice(5, 7));
  assert.equal(await panel.getByRole("heading").innerText(), `DIARIO · folio ${folio} · ${line.day}`,
    "La fecha del desglose no coincide con el auxiliar de " + period);
  assert.equal(await panel.getByRole("listitem").count(), 2);
}

await runLocal(async (open) => {
  const [org, company] = sql("lc", `SELECT org,company FROM lp_connections WHERE company LIKE 'hist_%'
    AND state='paused' AND cutoff='2026-01-01' ORDER BY modified_at DESC LIMIT 1`).split("|");
  assert.match(org, /^[a-f0-9-]{36}$/);
  assert.equal(company, "hist_" + org.slice(0, 12));
  const periods = sql("lp", `SELECT period FROM lc_monthly_snapshots WHERE company_id='${company}'
    AND period BETWEEN '2026-01-01' AND '2026-12-31' ORDER BY period`).split(/\r?\n/);
  assert.deepEqual(periods.map((p) => Number(p.slice(5, 7))), Array.from({ length: 12 }, (_, i) => i + 1));
  const before = revisions(company, org);
  const { page, errors, api, close } = await open("lp", "lp-" + company, "/integraciones/librecarga");
  try {
    await button(page, "Conciliación").click();
    const field = page.getByLabel("Fecha de corte", { exact: true });
    await region(page, "Estado de la conciliación").waitFor();
    const order = [1, 12, 2, 11, 3, 10, 4, 9, 5, 8, 6, 7];
    if (await field.inputValue() === periods[0]) order.reverse();
    order.push(order[0]);
    for (const [i, month] of order.entries()) {
      const period = periods[month - 1];
      // Retener la segunda consulta hasta comprobar el estado de carga.
      // Solo se permite el mismo origen local que acepta el contexto de runLocal.
      let release;
      if (i === 1) {
        const gate = new Promise((resolve) => { release = resolve; });
        await page.route(url("lp") + "/rest/v1/rpc/lc_monthly_close*", async (route) => {
          await gate;
          if (new URL(route.request().url()).origin !== url("lp")) return route.abort();
          await route.continue();
        }, { times: 1 });
      }
      const report = await read(page, company, period, "lc_monthly_close", async () => {
        try {
          await field.fill(period);
          if (release) {
            await page.getByText("Comparando saldos…", { exact: true }).waitFor();
            assert.equal(await page.locator("tr[data-metric]").count(), 0);
            assert.equal(await region(page, "Desglose de póliza").count(), 0);
          }
        } finally { release?.(); }
      });
      assert.equal(report.period, period);
      await checkReport(page, period, report);
      assert.equal(await region(page, "Auxiliar de LibrePaq · Ingresos").count(), 0);
      await journal(page, company, period);
    }
    assert.deepEqual(errors, []);
    assert.ok(!api.some(([, path]) => /\/rpc\/lc_review(_batch)?$/.test(path)));
    assert.deepEqual(revisions(company, org), before, "Una consulta alteró la integración o el diario");
    console.log("12 cortes, 60 rubros, regreso al primer mes y fecha de cada póliza verificados sin escrituras.");
  } finally {
    await close();
  }
});
