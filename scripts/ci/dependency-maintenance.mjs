import { appendFileSync, readFileSync } from 'node:fs';
import { images } from '../puente/local-config.mjs';

const read = file => readFileSync(file, 'utf8').trim();

// The scheduled job only runs Mondays. A manual review always includes the pins.
export function monthlyReview(event, date) {
  return event !== 'schedule' || date.getUTCDate() <= 7;
}

export function pins() {
  const nightly = read('.github/workflows/nightly-full-verification.yml');
  const bridge = read('.github/workflows/puente-contable.yml');
  return {
    node: read('.node-version'),
    bun: read('.bun-version'),
    deno: nightly.match(/deno-version: v([\d.]+)/)?.[1],
    peerBun: bridge.match(/bun-version: ['"]([\d.]+)['"]/)?.[1],
    postgres: nightly.match(/postgres@sha256:[a-f0-9]{64}/)?.[0],
  };
}

// Compare official releases. The npm wrappers may omit a runtime or tag an alpha as latest.
async function stableRelease(repository, request) {
  try {
    const response = await request('https://api.github.com/repos/' + repository + '/releases?per_page=20', {
      redirect: 'error', signal: AbortSignal.timeout(12000),
    });
    if (response.ok) {
      const versions = (await response.json()).filter(r => !r.prerelease && !r.draft)
        .map(r => r.tag_name.match(/^(?:bun-)?v(\d+\.\d+\.\d+)$/)?.[1]).filter(Boolean);
      if (versions.length) return versions.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0];
    } else await response.body?.cancel();
  } catch {
    // A failed registry request must not hide the pinned versions or stop the report.
  }
  return 'Sin verificar';
}

export async function monthlySummary(request = fetch) {
  const { node, bun, deno, peerBun, postgres } = pins();
  const [nextNode, nextBun, nextDeno] = await Promise.all(
    ['nodejs/node', 'oven-sh/bun', 'denoland/deno'].map(repository => stableRelease(repository, request)),
  );
  return [
    '## Revisión mensual de versiones e imágenes',
    '',
    '| Proyecto | Herramienta | Fijada | Mayor estable entre las 20 publicaciones recientes |',
    '| --- | --- | --- | --- |',
    `| LibreCarga | Node | ${node} | ${nextNode} |`,
    `| LibreCarga | Bun | ${bun} | ${nextBun} |`,
    `| Edge | Deno | ${deno} | ${nextDeno} |`,
    `| Puente · LibrePaq | Bun | ${peerBun} | ${nextBun} |`,
    '',
    'Revisar los saltos mayores del inventario y contrastar estas imágenes con el registro de cada proveedor antes de proponer cambios.',
    '',
    '- PostgreSQL de CI · `' + postgres + '`',
    ...Object.entries(images).map(([service, image]) => '- Puente ' + service + ' · `' + image + '`'),
    '',
  ].join('\n');
}

if (import.meta.main && monthlyReview(process.env.GITHUB_EVENT_NAME, new Date())) {
  const report = await monthlySummary();
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
}
