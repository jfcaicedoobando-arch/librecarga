import assert from 'node:assert/strict';
import test from 'node:test';
import { changes, emitsRuntime, mergeShardCoverage, shardArgs, verify } from './line-coverage.mjs';

const file = 'src/shared/engine/contratos.ts';
const contract = [
  "import type { Currency } from './currency';",
  'export interface Amount {',
  '  moneda: Currency;',
  '  centavos: number;',
  '}',
  'export type Balance = readonly Amount[];',
].join('\n');

test('contratos multilínea sin JavaScript no exigen instrumentación', () => {
  assert.equal(emitsRuntime(file, contract), false);
  assert.equal(emitsRuntime(file, 'export type { Amount } from "./otros";'), false);
  assert.equal(emitsRuntime(file, '/* encabezado */'), false);
});

test('un módulo con valor, efecto o código de presentación requiere cobertura', () => {
  for (const statement of [
    'export const saldo = 0;', 'export enum Status { Open }', "import './register';",
    "export { saldo } from './saldos';", 'export function cents(n: number) { return n * 100; }',
  ]) assert.equal(emitsRuntime(file, contract + '\n' + statement), true, statement);
  assert.equal(emitsRuntime('src/vista.tsx', 'export const ui = <span />;'), true);
  assert.throws(() => emitsRuntime(file, 'export type Amount = ;'), /analizar/);
});

test('el lector no acepta un módulo mixto sin instrumentar ni una muestra vacía', () => {
  const sample = 'SF:src/ok.ts\nDA:1,1\nend_of_record';
  const change = [{ file, lines: [1, 2, 3, 4, 5, 6] }];
  assert.equal(verify(sample, change, 80, false, () => contract), 100);
  assert.throws(() => verify(sample, change, 80, false, () => contract + '\nexport const x=1;'), /sin cobertura/);
  assert.throws(() => verify('', change, 0, false, () => contract), /global/);
});

test('combina aciertos de grupos distintos y conserva el último intento por grupo', () => {
  const inputs = { shards: 2, attemptByShard: ['1','3'] };
  const files = [];
  const result = mergeShardCoverage('.', inputs, path => {
    files.push(path);
    const first = files.length === 1;
    return ['SF:'+file,'DA:1,'+Number(first),'DA:2,'+Number(!first),'end_of_record'].join('\n');
  });
  assert.ok(files[0].endsWith('lines-1-attempt-1.lcov'));
  assert.ok(files[1].replaceAll('\\','/').endsWith('vitest-evidence-2-attempt-3/lines-2-attempt-3.lcov'));
  assert.equal(verify(result,[{file,lines:[1,2]}],0),100);
  assert.throws(()=>verify(result.split('end_of_record')[0],[{file,lines:[1,2]}],0),/mínimo 90/);
});

test('rechaza muestras ausentes, intentos inválidos y archivos truncados', () => {
  const collect = attempts=>mergeShardCoverage('.',{shards:2,attemptByShard:attempts},()=> 'SF:'+file+'\nDA:1,1');
  assert.throws(()=>collect([1]),/Grupos incompletos/);
  assert.throws(()=>collect([null,1]),/regular expression/);
  assert.throws(()=>collect([1,2]),/incompleto/);
});

test('los módulos modificados acotan la medición, el grupo conserva todas las pruebas', () => {
  const full=['node_modules/vitest/vitest.mjs','run','--shard=7/14'];
  assert.deepEqual(shardArgs('7/14',[]),full);
  assert.deepEqual(shardArgs('7/14',[{file}]),[
    ...full,'--coverage','--coverage.reporter=lcovonly','--coverage.include='+file,
  ]);
  assert.throws(()=>shardArgs('7/14 --retry',[]));
});

test('rechaza bases ausentes, nulas o inexistentes y permite un diff vacío válido', async () => {
  const {execFileSync} = await import('node:child_process');
  for (const base of [undefined, '', '0'.repeat(40), 'invalida', 'f'.repeat(40)]) assert.throws(()=>changes(base));
  assert.deepEqual(changes(execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()),[]);
});
