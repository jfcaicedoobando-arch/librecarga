import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { relevant } from './puente-plan.mjs';
import { changes, emitsRuntime, verify } from './line-coverage.mjs';

const output = (bin, ...args) => execFileSync(bin, args, { encoding: 'utf8', maxBuffer: 32e6 }).trimEnd();
export const git = (...args) => output('git', ...args);
export const dirty = () => git('status', '--porcelain', '--untracked-files=all');
export function context(mode) {
  const head = git('rev-parse', 'HEAD');
  const base = git('merge-base', 'origin/main', head);
  assert.match(base, /^[a-f0-9]{40}$/);
  if (mode === 'local' && dirty()) throw Error('Guarda el candidato en un commit local y deja limpio el árbol.');
  const paths = [...new Set([git('diff','--name-only','--no-renames','-z',base,'--'),
    git('ls-files','--others','--exclude-standard','-z')].join('\0').split('\0').filter(Boolean))];
  const dir = mkdtempSync(join(tmpdir(),'areas-'));
  const out = join(dir,'flags');
  let flags;
  try {
    execFileSync('bash', ['scripts/ci/detect-areas.sh'], { env:{...process.env, GITHUB_OUTPUT:out,
      EVENT_NAME: mode==='fast' && dirty() ? 'local' : 'pull_request', BASE_SHA:base, HEAD_SHA:head} });
    flags = readFileSync(out,'utf8');
  } finally { rmSync(dir,{recursive:true,force:true}); }
  const affected = key => {
    const value = flags.match(new RegExp('^'+key+'=(true|false)$','m'))?.[1];
    assert.ok(value, 'Detector incompleto: '+key);
    return value === 'true';
  };
  return { head, base, paths, edge:affected('edge'), database:affected('database'), bridge:relevant(paths) };
}

export function tools({edge,database,bridge}, mode) {
  const pkg = JSON.parse(readFileSync('package.json'));
  const all = mode === 'doctor';
  const list = [['node','--version','v'+pkg.engines.node],['bun','--version',pkg.engines.bun],
    ['git','--version'],['bash','--version'],['python3','--version']];
  if (edge || (bridge && mode!=='fast') || all) list.push(['deno','--version','deno 2.9.8']);
  if (mode !== 'fast') {
    list.push(['pdfinfo','-v'],['pdftotext','-v'],['gitleaks','version','8.24.3']);
    if ((database || all) && process.env.LC_PG_LOCAL==='1') list.push(['initdb','--version'],['pg_ctl','--version']);
    if (database || all) list.push(['pg_dump','--version','pg_dump (PostgreSQL) 17.'], ['psql','--version']);
    if (database || bridge || all) list.push(['docker','info']);
  }
  const missing = [];
  for (const [bin, arg, version] of list) {
    try {
      const actual = output(bin,arg).split('\n')[0];
      if (version && !(bin === 'pg_dump' ? actual.startsWith(version) : actual.split(' (')[0] === version))
        throw Error('se requiere '+version+', encontrado '+actual);
    } catch (e) { missing.push(bin+' '+(version??'')+' · '+e.message.split('\n')[0]); }
  }
  for (const file of ['node_modules/vitest/vitest.mjs','node_modules/typescript/bin/tsc','node_modules/typescript7/bin/tsc','bun.lock'])
    if (!existsSync(file)) missing.push(file+' · ejecuta bun install --frozen-lockfile');
  if ((bridge || all) && mode !== 'fast' && (!existsSync('../LibrePaq/node_modules') || !existsSync('../LibrePaq/supabase/functions/librecarga/index.ts')))
    missing.push('Prepara ../LibrePaq en main con sus dependencias');
  return missing;
}

export function quickTests(paths) {
  const global = !paths.length || paths.some(p => !existsSync(p) || !/^src\/.+\.tsx?$/.test(p) ||
    /^(src\/test\/|src\/main\.)/.test(p));
  if (global) return [['run']];
  const tests = paths.filter(p => /\.(test|spec)\.tsx?$/.test(p));
  const sources = paths.filter(p => !tests.includes(p));
  return [...(sources.length ? [['related','--run','--passWithNoTests',...sources]] : []),
    ['run','src/__tests__/architecture','src/lib/__tests__/architecture-baseline.test.ts',...tests]];
}

export function coveragePlan(base) {
  return changes(base).filter(({file}) => emitsRuntime(file,readFileSync(file,'utf8')));
}
export function coverageScore(files, path) {
  if (!files.length) return null;
  const data = readFileSync(path,'utf8');
  // Reportar cada incumplimiento aunque otro archivo también falle.
  const errors = [];
  for (const item of files) {
    try { verify(data,[item],0); } catch (e) { errors.push(e.message); }
  }
  if (errors.length) throw Error(errors.join('\n'));
  return verify(data,files,0);
}
