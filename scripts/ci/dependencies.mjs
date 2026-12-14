import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const prod=spawnSync('bun',['audit','--prod','--audit-level=high'],{stdio:'inherit'});
assert.equal(prod.status,0,'Auditoría de dependencias productivas');
const result=spawnSync('bun',['audit','--json'],{encoding:'utf8'});
assert.ok([0,1].includes(result.status));
const report=JSON.parse(result.stdout);
assert.ok(report&&typeof report==='object'&&!Array.isArray(report));
for (const [name,items] of Object.entries(report))for(const item of items){
  if(!['critical','high'].includes(item.severity))continue;
  throw Error('Alerta '+name+' '+item.url);
}

const path='eslint-suppressions.json';
const current=readFileSync(path,'utf8').replaceAll('\r','');
const base=process.env.BASE_SHA;
if(base && !/^0+$/.test(base)){
  assert.match(base,/^[0-9a-f]{40}$/);
  const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
  if(git('ls-tree','--name-only',base,'--',path)){
    const prior=JSON.parse(git('show',base+':'+path));
    for(const [file,rules] of Object.entries(JSON.parse(current))){
      for(const [rule,item] of Object.entries(rules)){
        assert.ok(Number.isSafeInteger(item.count)&&item.count>0&&item.count<=(prior[file]?.[rule]?.count??0),
          'Nueva excepción ESLint en '+file+' '+rule);
      }
    }
  }else assert.equal(createHash('sha256').update(current).digest('hex'),'d52716a3e488688eda69da08886ef1f2d21819d913976b69b9c3ded1259776f5','Cambió la base inicial de React Hooks');
}
