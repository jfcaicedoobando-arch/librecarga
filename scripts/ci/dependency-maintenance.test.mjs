import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { images } from '../puente/local-config.mjs';
import { monthlyReview, monthlySummary, pins } from './dependency-maintenance.mjs';

const read = path => readFileSync(path, 'utf8');
const yaml = path => JSON.parse(execFileSync('bun', ['-e',
  'console.log(JSON.stringify(Bun.YAML.parse(await Bun.stdin.text())))',
], { input: read(path), encoding: 'utf8', timeout: 10000 }));

test('Nightly still runs daily, with one weekly inventory and an explicit manual opt-in', () => {
  const flow = yaml('.github/workflows/nightly-full-verification.yml');
  assert.deepEqual(flow.on.schedule.map(s => s.cron), ['0 7 * * 1', '0 7 * * 0,2-6']);
  assert.equal(flow.on.workflow_dispatch.inputs.dependency_inventory.default, false);
  assert.deepEqual(flow.permissions, { contents: 'read' });
  const job = flow.jobs['dependency-inventory'];
  assert.equal(job.if, "github.event.schedule == '0 7 * * 1' || (github.event_name == 'workflow_dispatch' && inputs.dependency_inventory)");
  assert.deepEqual(job.steps.filter(step => step.run).map(step => step.run), [
    'node scripts/ci/dependency-inventory.mjs --output dependency-inventory.json',
    'node scripts/ci/dependency-maintenance.mjs',
  ]);
  assert.equal(job.steps.at(-1).with.path, 'dependency-inventory.json');
  assert.ok(!read('.github/workflows/ci.yml').includes('node scripts/ci/dependency-inventory.mjs --output'));
  assert.ok(monthlyReview('schedule', new Date('2026-12-07T07:00:00Z')));
  assert.ok(!monthlyReview('schedule', new Date('2026-12-14T07:00:00Z')));
  assert.ok(monthlyReview('workflow_dispatch', new Date('2026-12-14T07:00:00Z')));
});

test('Dependabot updates each Bun project weekly and keeps coupled packages together', () => {
  const projects = yaml('.github/dependabot.yml').updates.filter(u => u['package-ecosystem'] === 'bun');
  assert.deepEqual(projects.map(u => u.directory), ['/', '/remotion']);
  for (const project of projects) assert.equal(project.schedule.interval, 'weekly');
  const [root, video] = projects;
  for (const family of ['major', 'minor-patch']) {
    assert.deepEqual(root.groups['babel-' + family].patterns, ['@babel/core', '@babel/plugin-transform-private-methods']);
    assert.deepEqual(video.groups['remotion-' + family].patterns, ['remotion', '@remotion/*']);
    assert.deepEqual(video.groups['remotion-' + family]['update-types'], family.split('-'));
  }
});

test('the monthly report tracks the versions actually used by CI and the bridge, offline', async () => {
  const { node, bun, deno, peerBun, postgres } = pins();
  for (const file of ['package.json', 'remotion/package.json']) {
    const { engines } = JSON.parse(read(file));
    assert.equal(engines.node, node);
    assert.equal(engines.bun, bun);
  }
  assert.equal(images.gateway.split('-')[0], 'node:' + node);
  for (const file of ['ci', 'nightly-full-verification', 'puente-contable']) {
    const workflow = read('.github/workflows/' + file + '.yml');
    const versions = [...workflow.matchAll(/deno-version: v([\d.]+)/g)].map(m => m[1]);
    assert.deepEqual([...new Set(versions)], [deno]);
    if (file !== 'nightly-full-verification') assert.equal(workflow.match(/bun-version: ['"]([\d.]+)['"]/)?.[1], peerBun);
  }
  assert.match(peerBun, /^\d+\.\d+\.\d+$/);
  assert.ok(read('scripts/ci/local-plan.mjs').includes('deno ' + deno));
  for (const file of ['scripts/db/local-verify.sh', 'scripts/ci/database-full.sh']) {
    assert.ok(read(file).includes(postgres));
  }
  const report = await monthlySummary(async () => new Response(null, { status: 503 }));
  for (const pin of [...Object.values(pins()), ...Object.values(images)]) assert.ok(report.includes(pin));
  assert.match(report, /Sin verificar/);
});

test('monthly review ignores drafts, alphas and unavailable providers independently', async () => {
  const report = await monthlySummary(async url => {
    if (url.includes('denoland/')) throw Error('offline');
    if (url.includes('oven-sh/')) return Response.json([{ tag_name: 'bun-v1.9.1' }]);
    return Response.json([
      { tag_name: 'v27.0.0-alpha.1' }, { tag_name: 'v28.0.0', prerelease: true },
      { tag_name: 'v29.0.0', draft: true }, { tag_name: 'v26.9.0' }, { tag_name: 'v26.10.0' },
    ]);
  });
  assert.match(report, /Node .*\| 26\.10\.0 \|/);
  assert.equal(report.match(/Bun .*\| 1\.9\.1 \|/g)?.length, 2);
  assert.match(report, /Deno .*\| Sin verificar \|/);
});
