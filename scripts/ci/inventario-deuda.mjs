import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const path = 'scripts/lib/castsBaseline.ts';
const initialMarkers = 192;
const allowed = new Set([
  '**/__tests__/**', '**/*.test.ts', '**/*.test.tsx', 'src/lib/ui/__tests__/**',
  'src/components/ui/sonner.tsx', 'src/lib/ui/appFeedback.notices.ts',
]);

// Se lee el literal histórico sin ejecutar código de la revisión de referencia.
export function markerLimit(base = process.env.BASE_SHA) {
  if (!base || /^0+$/.test(base)) return initialMarkers;
  assert.match(base, /^[a-f0-9]{40}$/);
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
  if (!git('ls-tree', '--name-only', base, '--', path).trim()) return initialMarkers;
  const prior = git('show', base + ':' + path);
  const count = /^export const FROZEN_SAFE_CAST_MARKERS\s*=\s*(\d+)\s*;/m.exec(prior)?.[1];
  assert.ok(count, 'No se pudo leer el límite anterior de SAFE-CAST');
  return Math.min(initialMarkers, Number(count));
}

// Los controles de arquitectura ya detectan incumplimientos y excepciones obsoletas.
// Aquí se impide aumentar las excepciones junto con el cambio que las necesita.
export function checkInventory({ casts, architecture, markers, sonner }, limit) {
  assert.deepEqual(casts, {}, 'No se admiten nuevas excepciones de conversión');
  for (const [name, files] of Object.entries(architecture)) {
    assert.equal(files.size, 0, 'No se admiten nuevas excepciones en ' + name);
  }
  assert.ok(Number.isSafeInteger(markers) && markers >= 0 && markers <= limit,
    'El límite de SAFE-CAST no puede aumentar');
  const rule = sonner?.rules?.['architecture/direct-sonner'];
  assert.ok(rule?.[0] === 'error' && rule[1]?.paths?.some(p => p.name === 'sonner'),
    'Debe estar activa la regla de importación de Sonner');
  for (const exception of sonner.ignores) {
    assert.ok(allowed.has(exception), 'Nueva excepción de Sonner en ' + exception);
  }
}
