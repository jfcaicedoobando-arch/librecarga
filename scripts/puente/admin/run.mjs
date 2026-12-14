// Ejecutar después de las regresiones de negocio. Nunca usa cuentas ni destinos externos.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runLocal } from "../browser/driver.mjs";
import { paq, root } from "../local-docker.mjs";
import { createScenario, lc, lp, ok } from "./fixtures.mjs";
import { permissions } from "./permissions.mjs";
import { suspension, retries } from "./controls.mjs";
import { dashboards, support } from "./browser.mjs";

const out = join(root, "test-results/puente-admin");
mkdirSync(out, { recursive: true });
const version = (cwd) => execFileSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8", windowsHide: true }).trim();
const report = {
  estado: "en curso", inicio: new Date().toISOString(), diarioIntacto: false,
  commits: { libreCarga: version(root), librePaq: version(paq) }, pruebas: [],
};
const save = () => writeFileSync(join(out, "resultado.json"), JSON.stringify(report, null, 2) + "\n");
async function stage(nombre, test) {
  const stage = { nombre, estado: "en curso" };
  report.pruebas.push(stage);
  console.log("Integraciones · " + nombre);
  save();
  try {
    await test();
    stage.estado = "aprobado";
  } catch (error) {
    stage.estado = "fallido";
    throw error;
  } finally {
    save();
  }
}
// Incluye el diario ya poblado de todas las empresas y cada partida, también las no integradas.
const snapshot = () => lp(`SELECT md5(string_agg(to_jsonb(p)::text, ',' ORDER BY id)) FROM polizas p;
  SELECT md5(string_agg(to_jsonb(m)::text, ',' ORDER BY id)) FROM poliza_movements m;`);
save();
try {
  const scenario = await createScenario();
  const before = snapshot();
  assert.match(before, /^[a-f0-9]{32}\r?\n[a-f0-9]{32}$/);
  await stage("permisos", () => permissions(scenario));
  await stage("suspension", () => suspension(scenario));
  await stage("reintentos", () => retries(scenario));
  await runLocal(async (open) => {
    await stage("escritorio", () => dashboards(open, scenario, 1440, out));
    await stage("movil", () => dashboards(open, scenario, 390, out));
    await stage("soporte", () => support(open, scenario));
  });
  await stage("contabilidad", async () => {
    assert.equal(ok(await scenario.customer("revoke")).state, "revoked");
    assert.equal(lp(`SELECT active FROM lc_links WHERE company_id='${scenario.company}'`), "f");
    assert.equal(lc(`SELECT credential IS NULL FROM lp_connections WHERE org='${scenario.org}'`), "t");
    assert.equal(snapshot(), before);
    report.diarioIntacto = true;
  });
  report.estado = "aprobado";
} catch (error) {
  report.estado = "fallido";
  throw error;
} finally {
  report.fin = new Date().toISOString();
  save();
}
