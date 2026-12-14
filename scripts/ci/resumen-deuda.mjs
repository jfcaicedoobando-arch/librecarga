import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { FROZEN_CAST_DEBT, FROZEN_SAFE_CAST_MARKERS } from '../lib/castsBaseline.ts';
import { OVERSIZED_BASELINE } from '../lib/archBaselines.ts';

const erp = 'LibreCarga';
const reference = '2cae50ed8d16';
const qualityJob = 'quality';
const coverageLabel = 'Cobertura de módulos modificados';

// El inventario histórico incluye adaptadores necesarios. El control audit:sonner
// sigue impidiendo agregar consumidores fuera de la lista autorizada.
const historical = [
  'src/components/ui/sonner.tsx', 'src/lib/ui/appFeedback.notices.ts',
  'src/lib/ui/appFeedback.ts', 'src/hooks/shared/useToast.ts', 'src/hooks/shared/useCopyText.ts',
];

function importsSonner(name) {
  const file = new URL('../../' + name, import.meta.url);
  return existsSync(file) && /\bfrom\s+['"]sonner['"]/.test(readFileSync(file, 'utf8'));
}

export function inventory(casts = FROZEN_CAST_DEBT, oversized = OVERSIZED_BASELINE, imports = importsSonner) {
  const count = Object.values(casts).reduce((sum, amount) => sum + amount, 0);
  return [
    ['Conversiones de riesgo', 238, count],
    ['Importaciones directas de Sonner', 5, historical.filter(imports).length],
    ['Archivos con más de 200 líneas', 1, oversized.size],
  ];
}

function hooksCount() {
  const entries = JSON.parse(readFileSync(new URL('../../eslint-suppressions.json', import.meta.url), 'utf8'));
  return Object.values(entries).flatMap(Object.values).reduce((sum, rule) => sum + rule.count, 0);
}
const note = 'Sonner incluye los adaptadores de emisión y presentación. Los marcadores SAFE-CAST no cuentan como deuda.';

function totals(rows) {
  const sums = [0, 0];
  for (const [, before, now] of rows) {
    if (!Number.isSafeInteger(now) || now < 0) throw Error('Conteo inválido');
    sums[0] += before;
    sums[1] += now;
  }
  return [...rows, ['**Total**', ...sums]].map(([label, before, now]) =>
    '| ' + [label, before, Math.max(0, before - now), now].join(' | ') + ' |');
}

const states = new Map([
  ['success', 'Aprobado'], ['failure', 'Falló'], ['cancelled', 'Cancelado'], ['skipped', 'Omitido'],
]);
const state = value => states.get(value) ?? 'Sin dato';

function bridge(jobs, gate) {
  const plan = jobs['bridge-plan']?.result;
  const run = jobs.bridge?.result;
  if (plan !== 'success') return 'Plan · ' + state(plan);
  if (run === 'failure' || run === 'cancelled') return 'Pruebas · ' + state(run);
  if (gate !== 'success') return 'Verificación · ' + state(gate);
  return run === 'skipped' ? 'Omitido por alcance' : state(run);
}

function coverage(job) {
  const { coverage_pct: pct, coverage_seconds: seconds, coverage_state: status } = job?.outputs ?? {};
  const value = typeof pct === 'string' && /^\d{1,3}(?:\.\d{1,4})?$/.test(pct) && Number(pct) <= 100
    ? Number(pct).toFixed(2) + ' %' : 'Sin medición';
  const time = typeof seconds === 'string' && /^\d{1,6}$/.test(seconds) ? Math.floor(seconds / 60) + ' min ' + seconds % 60 + ' s' : 'Sin dato';
  return [
    '| ' + coverageLabel + ' | ' + value + ' |',
    '| Paso de cobertura | ' + state(status) + ' |',
    '| Duración del paso de cobertura | ' + time + ' |',
  ];
}

// needs no contiene tiempos de ejecución. Enlazamos al intento exacto de Actions
// para consultar la duración de cada trabajo sin pedir permisos de lectura.
function timing(env) {
  const { GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: id, GITHUB_RUN_ATTEMPT: attempt } = env;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^\d+$/.test(id) || !/^\d+$/.test(attempt)) return '';
  return '[Tiempos y resultados por trabajo](https://github.com/' + repo + '/actions/runs/' + id + '/attempts/' + attempt + ')';
}

export function summary(env, rows = inventory()) {
  let jobs;
  try { jobs = JSON.parse(env.RESULTS || '{}') ?? {}; }
  catch { jobs = {}; } // El texto crudo de una salida nunca debe llegar al log.
  return [
    '## Calidad acumulada de ' + erp,
    '',
    'Inventario versionado desde `' + reference + '`. ' + note,
    '',
    '| Categoría | Inicial | Eliminada | Restante |',
    '|---|---:|---:|---:|',
    ...totals(rows),
    '',
    'Seguimiento separado de reglas de React Hooks, con ' + hooksCount() + ' incidencias heredadas de las 216 iniciales. Marcadores SAFE-CAST revisados en el inventario actual, ' + FROZEN_SAFE_CAST_MARKERS + '.',
    '',
    '| Control | Resultado |',
    '|---|---|',
    '| CI hasta este paso | ' + state(env.CI_RESULT) + ' |',
    ...coverage(jobs[qualityJob]),
    '| Integración contable | ' + bridge(jobs, env.BRIDGE_CHECK) + ' |',
    ...(jobs['full-pilot'] ? ['| Piloto completo | ' + state(jobs['full-pilot'].result) + ' |'] : []),
    '',
    timing(env),
    '',
  ].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = summary(process.env);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
  else console.log(report);
}
