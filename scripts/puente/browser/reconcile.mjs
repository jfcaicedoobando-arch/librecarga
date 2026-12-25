import assert from "node:assert/strict";
import path from "node:path";
import { out } from "./apps.mjs";
import { runLocal } from "./driver.mjs";

await runLocal(async (open) => {
  const { page, issues, errors } = await open("lc", "lc-admin", "/contabilidad/librepaq");
  const period = "2026-11-30";
  await page.getByRole("tab", { name: "Conciliación" }).click();
  const [r] = await Promise.all([
    page.waitForResponse((r) => {
      if (!r.url().endsWith("/librepaq-sync")) return false;
      const body = r.request().postDataJSON();
      return body.action === "reconciliation" && body.period === period && !body.metric;
    }),
    page.getByLabel("Saldo al cierre del día").fill("30/11/2026"),
  ]);
  assert.equal(r.status(), 200);
  const { actual, expected } = await r.json();
  console.log("Cierre al", period, "LibreCarga", expected, "LibrePaq", actual);
  const table = page.getByRole("table", { name: "Conciliación de saldos en pesos al " + period });
  await table.waitFor();
  await table.getByRole("button", { name: "Costos facturados del mes" }).click();
  await page.getByText("Auxiliar de LibrePaq · Costos facturados del mes").waitFor();
  await table.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(out, "conciliacion.png") });
  assert.deepEqual(errors, []);
  assert.deepEqual(issues.filter(([path]) => path.includes("librepaq-sync")), []);
  assert.equal(Object.keys(actual).length, 5);
  for (const key of ["cxc", "cxp", "banks", "revenue", "costs"]) assert.equal(typeof actual[key], "number");
  assert.deepEqual(actual, expected);
  console.log("Cinco métricas conciliadas al centavo");
});
