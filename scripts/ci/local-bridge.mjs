import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { git } from './local-plan.mjs';
import { prepareLab } from './puente-lab.mjs';
import { validate } from './puente-verify.mjs';
import { checks } from '../puente/local-evidence.mjs';
import { assertLocalDocker } from '../puente/local-docker.mjs';

const peer = (...args) => git('-C','../LibrePaq',...args);
const json = p => JSON.parse(readFileSync(p,'utf8'));
const lab = mkdtempSync(join(tmpdir(),'lc-bridge-'));
const name = /^pc-(lc|lp)-(db|gateway|rest|auth|storage|edge)$/;
function containers() {
  return execFileSync('docker',['ps','-a','--format','{{.Names}}'],{encoding:'utf8'}).split(/\r?\n/).filter(n=>name.test(n));
}
const lc = git('rev-parse','HEAD');
const lp = peer('rev-parse','origin/main');
assert.equal(peer('rev-parse','HEAD'), lp, 'Actualiza ../LibrePaq a origin/main');
assert.equal(peer('status','--porcelain'), '', 'Usa una copia limpia de LibrePaq');
assertLocalDocker();
assert.deepEqual(containers(), [], 'Hay otro laboratorio del puente. No se modifica.');
const proxy = spawn(process.execPath,['scripts/puente/local-loopback.mjs'],{stdio:'inherit'});
try {
  await new Promise(resolve=>setTimeout(resolve,500));
  assert.equal(proxy.exitCode,null,'El proxy local no inició');
  const run = (...args) => execFileSync(process.execPath,args,{stdio:'inherit'});
  const out = join(lab,'api');
  await prepareLab(out);
  validate(json(join(out,'resultado.json')), {lc,lp,slot:'stable'}, checks(false).map(([n])=>n));
  run('scripts/puente/browser/run.mjs','--built');
  run('scripts/puente/browser/cutoffs.mjs');
  const ui=json('test-results/puente-browser/resultado.json');
  assert.deepEqual(ui.commits,{libreCarga:lc,librePaq:lp});
  assert.equal(ui.estado,'aprobado');
  assert.equal(ui.polizasDespues-ui.polizasAntes,2);
  assert.deepEqual(ui.pruebas.map(p=>p.nombre),['link','foreign','foreign','isolation','reconcile']);
  assert.ok(ui.pruebas.every(p=>p.estado==='aprobado'));
  assert.equal(peer('rev-parse','HEAD'),lp);
} finally {
  if (proxy.exitCode===null) {
    const done=once(proxy,'exit');
    proxy.kill();
    await done;
  }
  for (const n of containers()) {
    const [info]=JSON.parse(execFileSync('docker',['inspect',n],{encoding:'utf8'}));
    if (info.Config.Labels?.['dev.librecarga.puente-contable']==='local-v1' &&
        info.HostConfig.NetworkMode==='pc-puente-interno') {
      execFileSync('docker',['rm','-fv',info.Id]);
    }
  }
}
