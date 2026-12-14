import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const prod=spawnSync('bun',['audit','--prod','--audit-level=high'],{stdio:'inherit'});
assert.equal(prod.status,0,'Auditoría de dependencias productivas');
const result=spawnSync('bun',['audit','--json'],{encoding:'utf8'});
assert.ok([0,1].includes(result.status));
const report=JSON.parse(result.stdout);
assert.ok(report&&typeof report==='object'&&!Array.isArray(report));
const lock=readFileSync('bun.lock','utf8');
for (const [name,items] of Object.entries(report))for(const item of items){
  if(!['critical','high'].includes(item.severity))continue;
  // Excepción limitada al validador interno que el plugin requiere como Zod 3.
  // Responsable: mantenedores de LibreCarga. Sustituir al admitir Zod 4.
  if(name==='zod'&&item.severity==='high'&&item.url==='https://github.com/advisories/GHSA-mrhx-c7xc-m3w5'
    &&Date.now()<Date.parse('2027-01-13T00:00Z')
    &&lock.includes('"eslint-plugin-react-compiler/zod": ["zod@3.25.76"')
    &&lock.includes('"zod": ["zod@4.6.7"')&&lock.match(/\["zod@/g)?.length===2){
    console.log('::warning::Zod 3 exclusivo de eslint-plugin-react-compiler. Excepción GHSA-mrhx-c7xc-m3w5 hasta 2027-01-13.');
    continue;
  }
  throw Error('Alerta '+name+' '+item.url);
}
