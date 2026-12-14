import assert from "node:assert/strict";
import { runLocal } from "../browser/driver.mjs";
import { sql } from "../local-docker.mjs";

const slug = process.argv[2];
assert.match(slug, /^[a-f0-9]{8}$/);
const co = "pc_wf_" + slug;
const read = () =>
  sql(
    "lp",
    `SELECT json_build_array(count(distinct p.id),sum(m.cargo),sum(m.abono),
 count(s.shipment_id),sum(m.cargo_me),sum(m.abono_me),array_agg(m.id ORDER BY m.id))
 FROM polizas p JOIN poliza_movements m ON p.id=m.poliza_id
 LEFT JOIN lc_shipments s ON m.id=s.movement_id WHERE p.company_id='${co}'`,
  );
await runLocal(async (open) => {
  const before = read();
  const { page, errors, issues } = await open("lp", "wf-ct-" + slug, "/polizas");
  await page.locator("select").filter({ has: page.locator('option[value="11"]') }).first().selectOption("11");
  const edit = page.getByRole("button", { name: "Editar concepto", exact: true });
  await edit.first().waitFor();
  assert.equal(await edit.count(), 3);
  for (const button of await page.getByRole("button", { name: /Eliminar póliza|Revertir póliza/ }).all()) {
    assert.ok(await button.isDisabled());
  }
  const label = "Concepto revisado " + slug;
  await edit.first().click();
  const input = page.getByLabel("Concepto de la póliza", { exact: true });
  await input.fill(label);
  const result = page.waitForResponse((r) => r.url().endsWith("/rpc/lc_change_concept"));
  await page.getByRole("button", { name: "Guardar concepto" }).click();
  assert.equal((await result).status(), 200);
  await page.getByText(label, { exact: true }).first().waitFor();
  assert.equal(before, read());
  assert.equal(
    sql("lp", `SELECT count(*) FROM lc_concept_log WHERE company_id='${co}' AND new_concept='${label}'`),
    "1",
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(issues, []);
  console.log("A02. Edición en navegador, una auditoría y mismas partidas, importes y embarques.");
});
