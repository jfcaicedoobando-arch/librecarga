// Offline refresh from complete GitHub Actions artifacts. Never download timings during CI.
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { selectLatestReports, validateEvidence } from './verify-test-evidence.mjs';

function median(values) {
  if (!values.length) throw new Error('No samples for Vitest project');
  values.sort((a, b) => a - b);
  return (values[Math.floor(values.length / 2)] + values[Math.ceil(values.length / 2) - 1]) / 2;
}

export function buildWeights(runs) {
  const samples = new Map();
  for (const files of runs) {
    for (const file of files) {
      const key = file.project + ':' + file.path;
      const sample = file.durationMs + Object.values(file.phasesMs).reduce((a, b) => a + b, 0);
      if (!samples.has(key)) samples.set(key, []);
      samples.get(key).push(sample);
    }
  }
  const rows = [...samples].map(([key, values]) => ({
    key, project: key.split(':')[0], ms: median(values),
  }));
  const defaults = Object.fromEntries(['node', 'jsdom'].map(project => [
    project, median(rows.filter(row => row.project === project).map(row => row.ms)),
  ]));
  // Keep the 100 largest extra costs over the typical file in each environment.
  const extra = row => row.ms - defaults[row.project];
  const slow = rows.sort((a, b) => extra(b) - extra(a) || (a.key < b.key ? -1 : 1)).slice(0, 100);
  const round = ms => Math.max(50, 50 * Math.round(ms / 50));
  return {
    defaults: { node: round(defaults.node), jsdom: round(defaults.jsdom) },
    files: Object.fromEntries(slow.map(row => [row.key, round(row.ms)]).sort(([a], [b]) => a < b ? -1 : 1)),
  };
}

export function readRun(dir) {
  const paths = readdirSync(dir, { recursive: true });
  const read = file => JSON.parse(readFileSync(join(dir, file), 'utf8'));
  const catalog = read(paths.find(p => basename(p) === 'inventory.json'));
  const reports = selectLatestReports(paths.filter(p => /^vitest-shard-.*\.json$/.test(basename(p))).map(read));
  validateEvidence(catalog, reports, reports[0]?.shard.total);
  return reports;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const reports = process.argv.slice(2).map(readRun);
  const ids = new Set(reports.map(run => run[0].run.id));
  if (ids.size < 3 || ids.size !== reports.length || ids.has(null)) throw new Error('Use at least 3 distinct CI runs');
  console.log(JSON.stringify(buildWeights(reports.map(run => run.flatMap(r => r.files))), null, 2));
}
