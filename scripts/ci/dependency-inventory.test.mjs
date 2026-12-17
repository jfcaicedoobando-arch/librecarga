import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { inspect, readInventory, summary } from './dependency-inventory.mjs';

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'lc-inventory-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (name, data) => {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data));
  };
  put('bun.lock', {
    workspaces: { '': { dependencies: { alias: 'npm:@demo/real@1.2.3', xlsx: 'https://example.invalid' } } },
    packages: {
      alias: ['@demo/real@1.2.3'],
      'alias/transitive': ['transitive@1.0.0'],
      'other/transitive': ['transitive@1.0.0'],
      xlsx: ['xlsx@https://example.invalid/xlsx-0.20.3.tgz'],
    },
  });
  put('remotion/bun.lock', '{"workspaces":{"":{"devDependencies":{"tool":"2.0.0",},},},"packages":{"tool":["tool@2.0.0",],},}');
  put('scripts/ci/selector148/package-lock.json', {
    packages: { '': { dependencies: { pg: 'npm:@demo/pg@1.0.0' } }, 'node_modules/pg': { name: '@demo/pg', version: '1.0.0' } },
  });
  put('scripts/ci/demo-wire-lab/deps/package-lock.json', {
    packages: { '': { dependencies: { pg: '1.0.0' } }, 'node_modules/pg': { version: '1.0.0' } },
  });
  put('supabase/functions/test/index.ts', 'import "npm:@demo/real@1.2.3/cors"; import("npm:@demo/real@1.2.3")');
  put('supabase/functions/test/deno.json', { compilerOptions: { types: ['npm:@types/react@1.0.0'] } });
  put('docs/qa/historical/index.ts', 'import "npm:old@1.0.0"');
  return { root, put };
}

test('Bun, npm and Edge include aliases, nested dependencies and subpaths without historical copies', t => {
  const { root } = project(t);
  const rows = readInventory(root);
  assert.equal(rows.length, 8);
  assert.deepEqual(rows.find(r => !r.direct).locations, ['alias/transitive', 'other/transitive']);
  assert.equal(rows.find(r => r.locations.includes('alias')).name, '@demo/real');
  assert.deepEqual(rows.filter(r => r.scope === 'Edge').map(r => r.name), ['@types/react', '@demo/real']);
  assert.ok(rows.every(r => r.scope !== 'Edge' || r.locations.length === 1));
  assert.ok(rows.some(r => r.name === '@demo/pg' && r.direct));
  assert.ok(rows.some(r => r.name === 'pg' && r.direct));
  assert.ok(rows.some(r => r.name === 'tool' && r.direct));
  assert.equal(rows.find(r => r.name === 'xlsx').current, '0.20.3');
  assert.ok(!JSON.stringify(rows).includes('example.invalid'));
});

test('one npm request per package, bounded concurrency, no requests for external tarballs', async t => {
  const { root } = project(t);
  const urls = [];
  let active = 0;
  const result = await inspect(readInventory(root), async (url, options) => {
    assert.ok(options.signal instanceof AbortSignal);
    urls.push(url);
    assert.ok(++active <= 6);
    await Promise.resolve();
    active--;
    return Response.json({
      'dist-tags': { latest: '2.0.0' },
      versions: { '1.0.0': { deprecated: 'Archived' }, '1.2.3': {}, '2.0.0': {} },
    });
  });
  assert.equal(urls.length, 6);
  assert.equal(new Set(urls).size, urls.length);
  assert.ok(urls.includes('https://registry.npmjs.org/@demo%2freal'));
  assert.ok(!urls.some(url => url.includes('xlsx')));
  assert.deepEqual(result.totals, {
    packages: 7, directOutdated: 4, transitiveOutdated: 1, major: 5, deprecated: 4, pending: 1,
  });
  assert.match(summary(result), /Inventario parcial/);
});

test('numeric versions, equal prereleases, repeated package names and distinct installed versions', async () => {
  const rows = ['1.9.2', '1.10.0-rc.1', '1.10.0', '1.11.0'].map(current => ({ name: 'a', direct: true, current }));
  rows.push({ name: 'b', current: '1.0.0-beta.2', direct: false });
  const result = await inspect(rows, async url => Response.json({
    'dist-tags': { latest: url.endsWith('/a') ? '1.10.0' : '1.0.0-beta.2' },
    versions: Object.fromEntries(rows.map(r => [r.current, {}])),
  }));
  assert.equal(result.totals.directOutdated, 1);
  assert.equal(result.totals.major, 0);
  assert.equal(result.totals.pending, 0);
  assert.deepEqual(result.rows.map(r => r.outdated), [true, true, false, false, false]);
});

test('missing pins, network failures and partial metadata remain visible and do not block', async () => {
  const input = ['offline', 'limited', 'absent', 'range'].map(name => ({
    name, current: name === 'range' ? '^1' : '1.0.0', direct: true,
  }));
  const report = await inspect(input, async url => {
    if (url.endsWith('offline')) throw Error('timeout');
    if (url.endsWith('limited')) return new Response(null, { status: 429 });
    return Response.json({ 'dist-tags': { latest: '1.1.0' }, versions: { '1.1.0': {} } });
  });
  assert.equal(report.totals.pending, 4);
  assert.ok(report.rows.every(r => r.pending && r.outdated === undefined));
  assert.match(summary(report), /mínimos confirmados/);
  assert.match(summary(report), /HTTP 429/);
});

test('missing locked direct dependencies fail instead of publishing a clean inventory', t => {
  const { root, put } = project(t);
  put('bun.lock', { workspaces: { '': { dependencies: { missing: '1' } } }, packages: {} });
  assert.throws(() => readInventory(root), /sin resolución/);
});
