// Weekly report only. Reads pinned inputs from the checkout without installing or executing packages.
import { appendFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';

const packageName = /^(?:@[\w-][\w.-]*\/)?[\w-][\w.-]*$/;
const version = /^(\d+)\.(\d+)\.(\d+)(?:-([\w.-]+))?(?:\+[\w.-]+)?$/;

export function readInventory(root) {
  const entries = new Map();
  function add(scope, name, current, direct, location, external = false) {
    const key = JSON.stringify([scope, name, current, direct]);
    if (!entries.has(key)) {
      entries.set(key, { scope, name, current, direct, external, locations: [] });
    }
    const { locations } = entries.get(key);
    if (locations.at(-1) !== location) locations.push(location);
  }

  for (const path of ['bun.lock', 'remotion/bun.lock',
    'scripts/ci/demo-wire-lab/deps/package-lock.json', 'scripts/ci/selector148/package-lock.json']) {
    const bun = path.endsWith('bun.lock');
    const raw = readFileSync(join(root, path), 'utf8');
    // Bun writes trailing commas. Preserve string contents, including URLs and integrity values.
    const lock = JSON.parse(bun ? raw.replace(/"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g, s => s === ',' ? '' : s) : raw);
    const workspace = bun ? lock.workspaces[''] : lock.packages[''];
    const direct = new Set(Object.keys({ ...workspace.dependencies, ...workspace.devDependencies, ...workspace.optionalDependencies }));
    for (const [key, data] of Object.entries(lock.packages)) {
      if (!key) continue;
      const alias = bun ? key : key.slice('node_modules/'.length);
      const id = bun ? data[0] : null;
      const name = bun ? id.slice(0, id.indexOf('@', 1)) : data.name ?? key.split('node_modules/').at(-1);
      const resolved = bun ? id.slice(name.length + 1) : data.version;
      // Do not send URLs (e.g. SheetJS tarballs) or private paths to npm.
      const external = !version.test(resolved);
      const current = external ? resolved?.match(/-(\d+\.\d+\.\d+)\.tgz$/)?.[1] ?? null : resolved;
      add(path, name, current, direct.delete(alias), key, external);
    }
    if (direct.size) throw Error('Dependencias sin resolución en ' + path + ': ' + [...direct].join(', '));
  }

  const edge = join(root, 'supabase/functions');
  for (const file of readdirSync(edge, { recursive: true }).sort()) {
    if (!/(?:\.[cm]?[jt]sx?|deno\.jsonc?)$/.test(file)) continue;
    const source = readFileSync(join(edge, file), 'utf8');
    // Includes Deno compilerOptions, JSX references, dynamic import and npm subpaths.
    const imports = /["']npm:((?:@[\w.-]+\/)?[\w.-]+)(?:@([^/"'\s]+))?(?:\/[^"'\s]*)?["']/g;
    const location = file.replaceAll('\\', '/');
    for (const [, name, pin] of source.matchAll(imports)) {
      add('Edge', name, version.test(pin) ? pin : null, true, location);
    }
    for (const [, pin] of source.matchAll(/["']https:\/\/deno\.land\/std@([\d.]+)\//g)) {
      add('Edge', 'deno.land/std', pin, true, location, true);
    }
  }
  return [...entries.values()];
}

// Compare numeric releases with the stable latest tag, including installed prereleases.
function classify(row, metadata) {
  const tag = metadata['dist-tags']?.latest;
  const target = version.exec(tag);
  const installed = metadata.versions?.[row.current];
  if (!installed || !target || (target[4] && tag !== row.current) || !metadata.versions[tag]) {
    row.pending = 'Metadatos incompletos o sin versión estable';
    return;
  }
  const from = version.exec(row.current);
  const diff = [1, 2, 3].map(i => Number(target[i]) - Number(from[i])).find(Boolean);
  row.latest = tag;
  row.outdated = diff ? diff > 0 : Boolean(from[4]) && tag !== row.current;
  row.major = Number(target[1]) > Number(from[1]);
  row.deprecated = Boolean(installed.deprecated);
}

export async function inspect(entries, request = fetch) {
  const rows = entries.map(entry => ({ ...entry }));
  // One abbreviated packument per distinct public npm name, shared across versions, aliases and scopes.
  const groups = Map.groupBy(rows, row => row.name);
  const queue = groups.entries();
  const deadline = AbortSignal.timeout(180_000);
  async function worker() {
    for (const [name, group] of queue) {
      const pins = group.filter(row => {
        if (!row.external && packageName.test(name) && version.test(row.current)) return true;
        row.pending = 'Revisión manual de fuente externa o versión sin fijar';
        return false;
      });
      if (!pins.length) continue;
      try {
        deadline.throwIfAborted();
        const response = await request('https://registry.npmjs.org/' + name.replace('/', '%2f'), {
          redirect: 'error',
          signal: AbortSignal.any([deadline, AbortSignal.timeout(12_000)]),
          headers: { Accept: 'application/vnd.npm.install-v1+json' },
        });
        if (!response.ok) {
          await response.body?.cancel();
          for (const row of pins) row.pending = 'npm HTTP ' + response.status;
          continue;
        }
        const data = await response.json();
        for (const row of pins) classify(row, data);
      } catch {
        for (const row of pins) row.pending = 'Consulta npm no disponible';
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  const count = predicate => new Set(rows.filter(predicate).map(r => r.name)).size;
  return {
    totals: {
      packages: groups.size,
      directOutdated: count(r => r.direct && r.outdated),
      transitiveOutdated: count(r => !r.direct && r.outdated),
      major: count(r => r.major),
      deprecated: count(r => r.deprecated),
      pending: count(r => r.pending),
    },
    rows,
  };
}

export function summary({ totals, rows }) {
  const lines = [
    '## Inventario de dependencias de LibreCarga',
    '',
    totals.pending ? '**Inventario parcial.** Las cifras son mínimos confirmados.' : 'Se comprobaron todas las versiones incluidas.',
    'Cada columna cuenta nombres distintos. Un paquete puede ser directo en un proyecto y transitivo en otro.',
    '',
    '| Paquetes | Directas atrasadas | Transitivas atrasadas | Salto mayor | Descontinuadas | Sin verificar |',
    '| ---: | ---: | ---: | ---: | ---: | ---: |',
    '| ' + Object.values(totals).join(' | ') + ' |',
    '',
    '### Revisión prioritaria',
    '',
    '| Proyecto | Paquete | Actual | Última | Motivo |',
    '| --- | --- | --- | --- | --- |',
  ];
  const priority = r => r.pending ? 4 : r.deprecated ? 3 : r.direct && r.major ? 2 : r.direct && r.outdated ? 1 : 0;
  for (const r of rows.filter(priority).sort((a, b) => priority(b) - priority(a)).slice(0, 25)) {
    const reason = r.pending ?? (r.deprecated ? 'Descontinuada' : r.major ? 'Versión mayor' : 'Actualización');
    lines.push('| ' + [r.scope, r.name, r.current ?? 'Externa o sin fijar', r.latest ?? 'N/D', reason].join(' | ') + ' |');
  }
  lines.push('', 'El JSON incluye las resoluciones y ubicaciones por proyecto. La última versión publicada puede ser incompatible con los consumidores actuales.', '');
  return lines.join('\n');
}

if (import.meta.main) {
  const { values: { output } } = parseArgs({ options: { output: { type: 'string' } } });
  if (!output) throw Error('Usa --output <ruta.json>');
  const report = await inspect(readInventory(process.cwd()));
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  const markdown = summary(report);
  console.log(markdown);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
}
