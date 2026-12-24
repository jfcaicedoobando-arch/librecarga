import assert from "node:assert/strict";
import path from "node:path";
import { out } from "../browser/apps.mjs";
import { runLocal } from "../browser/driver.mjs";
import { withExerciseReader } from "./lector-ejercicio.mjs";

const slug = process.argv[2];
assert.match(slug, /^[a-f0-9]{8}$/);
const role = "wf-ct-" + slug;
await runLocal(open => withExerciseReader(role, async () => {
  const {page,errors,issues} = await open("lp",role,"/integraciones/librecarga");
  await page.getByRole("region", { name: "Reconstrucción contable" }).waitFor();
  await page.getByRole("row").filter({hasText:"Fecha de devengo"}).getByRole("button").click();
  const date = page.getByLabel("Fecha de contabilización");
  const preview = page.getByRole("button",{name:"Previsualizar contabilización"});
  assert.equal(await date.inputValue(),"2026-11-24");
  assert.equal(await date.getAttribute("min"),"2026-11-24");
  await date.fill("2026-11-02");
  await page.getByRole("alert").filter({hasText:"Elige el 2026-11-24"}).waitFor();
  assert.ok(await preview.isDisabled());
  assert.equal(await page.getByRole("button",{name:"Aprobar propuesta"}).count(),0);
  await page.screenshot({path:path.join(out,"regresion19-FIN-04.png")});
  await date.fill("2026-11-24");
  await preview.click();
  await page.getByRole("button",{name:"Aprobar propuesta"}).waitFor();
  assert.deepEqual(errors,[]);
  assert.deepEqual(issues,[]);
}));
