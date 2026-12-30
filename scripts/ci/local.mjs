import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, openSync, closeSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { context, git, dirty, tools, quickTests, coveragePlan, coverageScore } from './local-plan.mjs';

import { assertLocalDocker } from '../puente/local-docker.mjs';

const mode = process.argv[2];
const node = process.execPath;
const audit = name => ['bun','run','audit:'+name];
const schema = ['manifest','schema','schema-functions','migrations','replay-mirror','rpc-sync'];
const heavy = ['typecheck','lint','tests','coverage','build','pdf','database','replay','bridge','edge','unused'];
const snapshot = 'import sys,pathlib;sys.path.insert(0,"scripts/ci");from gitleaks_snapshot import scan;scan(pathlib.Path.cwd(),"push",{"before":sys.argv[1],"after":sys.argv[2]},None)';

export async function execute(tasks, run) {
  // Una tarea intensiva más un control ligero. Un fallo no cancela sus pares.
  const results = [];
  async function lane(group) {
    for (const [name,cmd,requires] of group) {
      const start = Date.now();
      let status = 'ok', reason;
      try {
        if (requires && !results.some(r=>r.name===requires && r.status==='ok')) status='blocked';
        else if (cmd === null) status='skipped';
        else await run(name,cmd);
      } catch (error) { status='failed'; reason=error.message; }
      results.push({name,status,reason,ms:Date.now()-start});
      console.log(status, name, reason ?? '');
    }
  }
  await Promise.all([true,false].map(flag=>lane(tasks.filter(([n])=>heavy.includes(n)===flag))));
  return results;
}

function command(file, [bin,...args], env) {
  return new Promise((resolve,reject)=>{
    const fd=openSync(file,'a');
    try {
      const child=spawn(bin,args,{env,stdio:['ignore',fd,fd],windowsHide:true});
      child.on('error',reject);
      child.on('close',code=>code===0 ? resolve() : reject(Error('Salida '+code+' · '+file)));
    } finally { closeSync(fd); }
  });
}

// Un laboratorio compartido puede reducir el paralelismo sin cambiar la selección
// de archivos, los límites de tiempo, los umbrales ni el plan remoto.
function maxWorkers(limit, configured) {
  if (configured !== undefined && !/^[1-6]$/.test(configured)) throw Error('LC_CI_WORKERS debe estar entre 1 y 6.');
  return '--maxWorkers=' + Math.min(limit, Number(configured ?? limit));
}

function fastPlan(c) {
  const files=c.paths.filter(p=>existsSync(p) && /\.[cm]?[jt]sx?$/.test(p));
  const all = files.length>100 || c.paths.some(p=>!existsSync(p)||!p.startsWith('src/'));
  const tasks = [
    ['lint',['bun','run','lint','--','--max-warnings','0']],
    ['typecheck',['bun','run','typecheck']],
    ['casts',[node,'scripts/ci/casts.mjs']],
  ];
  if (!all && files.length) tasks[0][1]=[node,'node_modules/eslint/bin/eslint.js','--max-warnings=0','--',...files];
  const tests = all ? [['run']] : quickTests(c.paths);
  for (const args of tests) tasks.push(['tests',[node,'node_modules/vitest/vitest.mjs',...args,maxWorkers(4,process.env.LC_CI_WORKERS)]]);
  if (c.edge) tasks.push(['edge',['bash','scripts/check-edge-entrypoints.sh']]);
  if (c.database) for(const n of schema) tasks.push([n,audit(n)]);
  return tasks;
}

export function fullPlan(c, files, dir, workers = process.env.LC_CI_WORKERS) {
  const lc = files.length ? ['--coverage','--coverage.reporter=lcovonly','--coverage.reportsDirectory='+dir,
    ...['lines','functions','statements','branches'].map(k=>'--coverage.thresholds.'+k+'=0'),
    ...files.map(x=>'--coverage.include='+x.file)] : [];
  const tasks=[
    ['offline',['bash','scripts/ci/offline.sh']],
    ['workflow',['bash','scripts/ci/lint-workflows.sh']],
    ['lint',['bun','run','lint','--','--max-warnings','0']],
    ['unused',['bun','run','lint:unused']],
    ['typecheck',['bun','run','typecheck']],
    ['remotion',['bash','scripts/ci/typecheck-remotion.sh']],
    ['casts',[node,'scripts/ci/casts.mjs']],
    ['contracts',['bun','run','test:dependencies']],
    ['guards',[node,'--test',...['casts','inventario-deuda','resumen-deuda','runtime-coverage'].map(k=>'scripts/ci/'+k+'.check.mjs'),'scripts/ci/puente.test.mjs']],
    ['dependencies',[node,'scripts/ci/dependencies.mjs']],
    ...['no-env','soft-delete','sonner'].map(n=>[n,audit(n)]),
    ['secrets',['gitleaks','git','--redact','--log-opts='+c.base+'..'+c.head,'.']],
    ['snapshot',['python3','-B','-c',snapshot,c.base,c.head]],
    ['tests',[node,'node_modules/vitest/vitest.mjs','run',maxWorkers(6,workers),...lc]],
    ['coverage',files.length ? 'verify' : null,'tests'],
    ['pdf',['bun','run','test:pdf']],
    ['build',['bash','-ec','bun run build --manifest && bash scripts/check-bundle-size.sh && node scripts/check-login-bundle-size.mjs && bash scripts/check-sourcemaps.sh']],
    ['edge',c.edge ? ['bash','scripts/ci/edge.sh'] : null],
  ];
  if (c.database) for (const n of schema) tasks.push([n,audit(n)]);
  tasks.push(['database',c.database ? ['bash','scripts/db/local-verify.sh','--no-behavioral','--check-baseline',...(process.env.LC_PG_LOCAL==='1'?['--backend','local']:[])] : null],
    ['replay',c.database ? [node,'scripts/puente/local-replay-direct.mjs','--run','--lc'] : null],
    ['bridge',c.bridge ? [node,'scripts/ci/local-bridge.mjs'] : null]);
  return tasks;
}

async function main() {
  if (!['doctor','local','fast'].includes(mode)) throw Error('Indica doctor, fast o local');
  const full=mode==='local';
  const c=context(mode);
  const dir=mkdtempSync(join(tmpdir(),'librecarga-ci-'));
  const env={...process.env,BASE_SHA:c.base,CI:'true',RUNNER_TEMP:dir,PYTHONDONTWRITEBYTECODE:'1',DENO_NO_PACKAGE_JSON:'1',
    NODE_OPTIONS:'--max-old-space-size=5500',LC_PR_COVERAGE:'1',ANALYZE:'false',CI_REPORT_COMPRESSED_SIZE:'false',
    VITE_SUPABASE_URL:'http://127.0.0.1:54321',SUPABASE_URL:'http://127.0.0.1:54321',
    VITE_SUPABASE_PROJECT_ID:'ci-mock',VITE_SUPABASE_PUBLISHABLE_KEY:'ci-mock',VITE_SENTRY_DSN:''};
  for(const key of Object.keys(env)) if (/^(SENTRY_|SUPABASE_(ACCESS|SERVICE)|GITHUB_TOKEN|GH_TOKEN|PGPASSWORD|DATABASE_URL)/.test(key)) delete env[key];
  console.log(mode,c.head,'base',c.base,c.paths.length,'cambios',dir);
  const errors=tools(c,mode);
  if (full && (c.database || c.bridge)) {
    assertLocalDocker();
    if (c.database && process.env.LC_PG_LOCAL!=='1' && execFileSync('docker',
      ['ps','-a','--filter','name=^/elogistix-verify-db$','--format','{{.Names}}'],{encoding:'utf8'}).trim())
      errors.push('El contenedor elogistix-verify-db está ocupado.');
  }
  if ((full && c.bridge) || mode==='doctor') {
    try {
      const peer=(...args)=>git('-C','../LibrePaq',...args);
      if (peer('status','--porcelain') || peer('rev-parse','HEAD')!==peer('rev-parse','origin/main'))
        errors.push('Usa una copia limpia y actualizada de ../LibrePaq');
    } catch { errors.push('No se puede verificar ../LibrePaq contra origin/main'); }
  }
  if (errors.length) throw Error(errors.join('\n'));
  if (full && (c.database || c.bridge)) {
    await command(join(dir,'images.log'),[process.execPath,'scripts/puente/ci-images.mjs',c.bridge?'both':'lc'],env);
  }
  if (full) await command(join(dir,'install.log'),['bash','scripts/ci/install.sh'],env);
  if (mode==='doctor') await command(join(dir,'lock.log'),['bun','install','--frozen-lockfile','--ignore-scripts','--dry-run'],env);
  if (mode==='doctor') {
    console.log('Herramientas, dependencias y referencia disponibles.');
    return;
  }
  const files=full ? coveragePlan(c.base) : [];
  const report={mode,commit:c.head,base:c.base,changed:c.paths.length,executable:files.length,
    started:new Date().toISOString(),coverage:null,remoteOnly:['H14 integral','Vigencia de PR vinculados','Evidencia de shards']};
  const tasks=full ? fullPlan(c,files,join(dir,'lcov')) : fastPlan(c);
  report.results=await execute(tasks,async(name,cmd)=>{
    if(cmd==='verify') report.coverage=coverageScore(files,join(dir,'lcov/lcov.info'));
    else await command(join(dir,name+'.log'),cmd,env);
  });
  if (full && (git('rev-parse','HEAD')!==c.head || dirty() || git('merge-base','origin/main','HEAD')!==c.base))
    report.results.push({name:'candidato modificado durante la ejecución',status:'failed'});
  report.finished=new Date().toISOString();
  const output=join(dir,'resultado.json');
  writeFileSync(output,JSON.stringify(report,null,2));
  console.log('Informe',output,'· Cobertura',report.coverage ?? 'no aplica');
  const failed=report.results.filter(r=>['blocked','failed'].includes(r.status));
  if (failed.length) throw Error('Pendiente: '+failed.map(r=>r.name).join(', '));
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(error=>{ console.error(error.message); process.exitCode=1; });
