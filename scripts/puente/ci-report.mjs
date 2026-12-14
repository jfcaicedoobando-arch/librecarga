// Lista cerrada de campos publicables. Los registros del navegador pueden incluir datos de prueba.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checks } from "./local-evidence.mjs";

const passed = (rows, status = "aprobado") => rows.filter(row => row.estado === status).length;
const series = (prefix, total) => Array.from({ length: total }, (_, i) => prefix + String(i + 1).padStart(2, "0"));
const required19 = [...series("FIN-", 9), "TES-01", "LOG-01", "LOG-02", "COM-01", "CIE-01", ...series("UI-", 5)];
const required15 = series("AF-", 15);
const required17 = series("A", 17);

const adminChecks = ["permisos", "suspension", "reintentos", "escritorio", "movil", "soporte", "contabilidad"];

export const expectedCases = [...series("H",13),...[10,11,13,15,16,22,23,30].map(day=>"cut-"+day)];
export function summarize({ api, ui, r19, r17, r15, admin, cases }, lc, lp) {
  const stages = api?.etapas ?? [];
  const browser = ui?.pruebas ?? [];
  const previous = r19?.resultados ?? [];
  const current = r17?.pruebas ?? [];
  const audit = r15?.pruebas ?? [];
  const ids15 = new Set(audit.filter(row => row.estado === "aprobado").flatMap(row => row.ids));
  const expected = checks(true);
  const ids19 = new Set(previous.filter(row => row.estado === "aprobado").flatMap(row => row.hallazgos));
  const ids17 = new Set(current.filter(row => row.estado === "aprobada").flatMap(row => row.ids));
  const revisions = [lc, lp].every(sha => /^[0-9a-f]{40}$/.test(sha)) &&
    [api, ui, admin].every(report => report?.commits?.libreCarga === lc && report?.commits?.librePaq === lp) &&
    [r19, r17, r15].every(report => report?.bases?.lc === lc && report?.bases?.lp === lp);
  const installation = stages.at(-1)?.coincideConActualizacion === true;
  const confirmed = expectedCases.filter(id=>cases?.includes(id));
  const complete = confirmed.length===expectedCases.length && revisions && installation &&
    [api, ui, r19, r17, r15, admin].every(report => report?.estado === "aprobado") &&
    admin.pruebas?.length === adminChecks.length && admin.diarioIntacto === true &&
    adminChecks.every((nombre, i) => admin.pruebas[i]?.nombre === nombre && admin.pruebas[i]?.estado === "aprobado") &&
    stages.length === expected.length && passed(stages) === stages.length &&
    expected.every(([name], index) => stages[index].nombre === name) &&
    browser.map(row => row.nombre).join(",") === "link,foreign,foreign,isolation,reconcile" &&
    passed(browser) === browser.length && ui.polizasDespues - ui.polizasAntes === 2 &&
    passed(previous) === previous.length && required19.every(id => ids19.has(id)) &&
    passed(audit) === audit.length && required15.every(id => ids15.has(id)) &&
    ["independiente", "independiente-ui", "aplicacion", "devolucion", "baja-sin-acuse", "traspaso"]
      .every(name => audit.some(row => row.nombre === name)) &&
    passed(current, "aprobada") === current.length && required17.every(id => ids17.has(id));
  return {
    estado: complete ? "aprobado" : "fallido",
    libreCarga: lc, librePaq: lp, revisionesCoinciden: revisions, instalacionCoincide: installation,
    casos: confirmed,
    etapas: passed(stages), navegador: passed(browser), administracion: passed(admin?.pruebas ?? []),
    hallazgos19: required19.filter(id => ids19.has(id)).length,
    hallazgos15: required15.filter(id => ids15.has(id)).length,
    hallazgos17: required17.filter(id => ids17.has(id)).length,
  };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const read = file => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
  const report = summarize({
    cases: fs.existsSync(process.env.PUENTE_CASES || "") ? fs.readFileSync(process.env.PUENTE_CASES,"utf8").trim().split(/\r?\n/) : [],
    api: read("evidencia-puente/resultado.json"),
    ui: read("test-results/puente-browser/resultado.json"),
    r19: read("test-results/puente-browser/regresion19.json"),
    r15: read("test-results/puente-regresion15/resultado.json"),
    r17: read("test-results/puente-regresion17/resultado.json"),
    admin: read("test-results/puente-admin/resultado.json"),
  }, process.env.LC_SHA, process.env.LP_SHA);
  fs.writeFileSync("evidencia-puente/ci.json", JSON.stringify(report, null, 2) + "\n");
  console.log(report);
  if (report.estado !== "aprobado") process.exitCode = 1;
}
