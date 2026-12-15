import assert from 'node:assert/strict';
import { test } from 'node:test';
import config from '../../eslint.config.js';
import {
  HOOKS_CONTEXTS_BASELINE, PAGES_COMPONENTS_BASELINE, OVERSIZED_BASELINE,
} from '../lib/archBaselines.ts';
import { FROZEN_CAST_DEBT, FROZEN_SAFE_CAST_MARKERS } from '../lib/castsBaseline.ts';
import { checkInventory, markerLimit } from './inventario-deuda.mjs';

const sonner = config.find(block => block.name === 'no-direct-sonner');
const current = {
  casts: FROZEN_CAST_DEBT, markers: FROZEN_SAFE_CAST_MARKERS,
  architecture: { HOOKS_CONTEXTS_BASELINE, PAGES_COMPONENTS_BASELINE, OVERSIZED_BASELINE }, sonner,
};

test('La configuración vigente mantiene vacíos los inventarios saldados', () => {
  checkInventory(current, markerLimit());
});

test('No se puede autorizar deuda nueva editando el mismo inventario', () => {
  const check = changes => checkInventory({ ...current, ...changes }, 192);
  assert.throws(() => check({ casts: { 'src/a.ts#Cliente': 1 } }), /conversión/);
  for (const name of Object.keys(current.architecture)) {
    assert.throws(() => check({ architecture: { [name]: new Set(['src/a.ts']) } }), /excepciones/);
  }
  assert.throws(() => check({ markers: 193 }), /SAFE-CAST/);
  assert.throws(() => checkInventory({ ...current, markers: 190 }, 189), /SAFE-CAST/);
  check({ markers: 0 });
});

test('Sonner admite los adaptadores actuales y rechaza rutas nuevas o comodines', () => {
  for (const extra of ['src/hooks/shared/useToast.ts', 'src/lib/**', '**/*']) {
    const extended = { ...sonner, ignores: [...sonner.ignores, extra] };
    assert.throws(() => checkInventory({ ...current, sonner: extended }, 192), /Sonner/);
  }
  assert.throws(() => checkInventory({ ...current, sonner: undefined }, 192), /Sonner/);
});
