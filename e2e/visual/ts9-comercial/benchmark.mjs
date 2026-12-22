// Comparación alternada de los mismos datos contra dos builds locales (ver README).
import { deepStrictEqual, equal } from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [base, candidate] = process.argv.slice(2);
if (!base || !candidate) throw Error("Indica los directorios base y candidato");

async function load(dir) {
  const loadFile = (file) => import(pathToFileURL(resolve(dir, file)).href);
  return {
    ...await loadFile("costeo/tarifario/importarTarifas.js"),
    ...await loadFile("costeo/tarifario/duplicadosTarifas.js"),
    ...await loadFile("embarques/services/reconciliacion3Columnas.helpers.js"),
  };
}

const before = await load(base);
const after = await load(candidate);
const catalog = {
  puertos: [{ id: "p1", name: "Shanghai", code: "CNSHA" }, { id: "p2", name: "Manzanillo", code: "MXZLO" }],
  agentes: [{ id: "a1", nombre: "Agente" }],
  navieras: [{ id: "n1", name: "Naviera" }],
  tipos: [{ id: "t20", code: "20GP" }, { id: "t40", code: "40HC" }],
  rutas: Array.from({ length: 4_000 }, (_, i) => ({
    id: String(i), puerto_origen_id: "p1", puerto_destino_id: i === 3999 ? "p2" : "aux" + i,
  })),
};
const rows = Array.from({ length: 3_000 }, (_, i) => ({
  Origen: i % 2 ? "CNSHA" : "MXZLO", Destino: i % 2 ? "MXZLO" : "CNSHA", Agente: "Agente", Naviera: "Naviera",
  'Tarifa 20"': 900 + i, Inicio: "01/01/2026", Fin: "31/12/2026", "Días": "14",
}));
const tariffs = before.prepararImportacion(rows, catalog).tarifas;
equal(tariffs.length, rows.length);
const costs = Array.from({ length: 1_000 }, (_, i) => ({
  concepto: "Costo " + i, moneda: i % 2 ? "USD" : "MXN", costo_total: i + 10,
}));
const changes = costs.map(({ concepto, moneda, costo_total }, i) => ({
  concepto, moneda: i % 3 ? moneda : undefined, monto_actual: costo_total + 0.5,
})).reverse();

function benchmark(name, run) {
  const times = [[], []];
  for (let i = 0; i < 5; i++) {
    const results = [];
    for (const index of (i % 2 ? [1, 0] : [0, 1])) {
      const api = index === 0 ? before : after;
      const start = performance.now();
      results[index] = run(api);
      times[index].push(Number((performance.now() - start).toFixed(2)));
    }
    deepStrictEqual(results[0], results[1]);
  }
  console.log(JSON.stringify({ name, times, medianMs: times.map(series => [...series].sort((a, b) => a - b)[2]) }));
}
benchmark("prepararImportacion", api => api.prepararImportacion(rows, catalog));
benchmark("detectarConflictos", api => api.detectarConflictos(tariffs, [], catalog.rutas, "2026-01-01"));
benchmark("buildFilas3C", api => api.buildFilas3C(costs, changes, []));
