import { verified } from "../evidence-case.mjs";
// En el laboratorio ya poblado por run.mjs. Sólo consulta saldos y el auxiliar.
import assert from "node:assert/strict";
import { sql } from "../local-docker.mjs";
import { call, fixture, login } from "../local-fixtures.mjs";
import { runLocal } from "./driver.mjs";

async function verifyDetails(period, expected) {
  const session = await login("lc", "lc-admin");
  for (const [metric, value] of Object.entries(expected)) {
    const result = await call("lc", "/functions/v1/librepaq-sync", {
      token: session.access_token, method: "POST",
      body: { action: "closing-detail", org: fixture.org, period, metric, page: 0 },
    });
    assert.equal(result.status, 200, result.data?.error);
    const { rows, count } = result.data;
    assert.equal(rows.length, count);
    assert.ok(rows.length && rows.every(r => Number.isFinite(r.value)));
    assert.equal(rows.reduce((n, r) => n + Math.round(100 * r.value), 0), Math.round(100 * value), metric);
    if (["costs", "revenue"].includes(metric)) {
      assert.ok(rows.every(r => r.ledger?.amount === r.value && r.ledger.polizas.length > 0), metric);
    } else {
      assert.ok(rows.every(r => r.ledger === undefined), metric);
    }
  }
  console.log("Auxiliares de los cinco rubros y cruces por documento verificados.");
}

await runLocal(async (open) => {
  const { page, errors, issues } = await open("lc", "lc-admin", "/contabilidad/librepaq");
  await page.getByRole("tab", { name: "Conciliación" }).click();
  const metrics = ["banks", "costs", "cxc", "cxp", "revenue"];
  const invoices = Number(sql("lc", `SELECT count(*) FROM proveedor_facturas
    WHERE organization_id='${fixture.org}' AND fecha_emision='2026-11-23'
    AND folio_proveedor ~ '^UI-[A-F0-9]{8}$' AND estado='Vigente'
    AND moneda='USD' AND total=123.45 AND tipo_cambio_usd=18.50`));
  assert.ok(invoices >= 2, "Ejecuta primero las dos compras de run.mjs");
  for (const day of [10, 11, 13, 15, 16, 22, 23, 30]) {
    const period = "2026-11-" + day;
    const [response] = await Promise.all([
      page.waitForResponse((r) => {
        if (!r.url().endsWith("/librepaq-sync") || r.request().method() !== "POST") return false;
        const body = r.request().postDataJSON();
        return body.action === "reconciliation" && body.period === period && !body.metric;
      }),
      page.getByLabel("Saldo al cierre del día").fill(day + "/11/2026"),
    ]);
    assert.equal(response.status(), 200);
    const { actual, expected, closing } = await response.json();
    assert.deepEqual(Object.keys(actual).sort(), metrics);
    for (const metric of metrics) assert.ok(Number.isFinite(actual[metric]));
    assert.deepEqual(actual, expected, "Saldos distintos al " + period);
    // Control independiente por hechos de la demo, incluso si los dos ERP se equivocan igual.
    const costs = day < 22 ? 0 : (3700000 + (day >= 23 ? invoices * 228383 : 0)) / 100;
    assert.deepEqual(actual, {
      banks: day >= 11 ? 58 : 0,
      cxc: day >= 11 && day < 16 ? 58 : 116,
      cxp: costs,
      costs,
      revenue: 100,
    }, "Importes inesperados para las operaciones de prueba del " + period);
    // Un receptor anterior al cierre mensual únicamente ofrece saldos.
    if (day === 30 && closing) await verifyDetails(period, expected);
    await page.getByRole("table", { name: "Conciliación de saldos en pesos al " + period }).waitFor();
    verified("cut-" + day);
  }
  const table = page.getByRole("table", { name: "Conciliación de saldos en pesos al 2026-11-30" });
  await table.getByRole("button", { name: "Costos facturados del mes" }).click();
  await page.getByText("Auxiliar de LibrePaq · Costos facturados del mes").waitFor();
  await page.getByText(/Documento extranjero sin CFDI/i).first().waitFor();
  assert.doesNotMatch(await page.locator("body").innerText(), /EXT-LC-[0-9A-F]{64}/i);
  assert.deepEqual(errors, []);
  assert.deepEqual(issues.filter(([path]) => path.includes("librepaq-sync")), []);
  console.log("Ocho cortes y auxiliar de costos verificados.");
});
