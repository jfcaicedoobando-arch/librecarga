// Ejecutar con Node 26 desde la raíz de cada revisión, incluso con el script
// de otra copia. Comparamos resultados completos sin imponer tiempos al CI.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const archivo = resolve('src/features/costeo/tarifario/importarTarifas.ts');
const { prepararImportacion } = await import(pathToFileURL(archivo).href);
const puertos = Array.from({ length: 1000 }, (_, i) => ({
  id: 'p' + i, code: 'A' + i, name: 'Puerto ' + i,
}));
const catalogos = {
  puertos,
  agentes: [{ id: 'a1', nombre: 'Agente' }],
  navieras: [{ id: 'n1', name: 'Naviera', code: 'NAV' }],
  tipos: [{ id: 't20', code: '20GP' }, { id: 't40', code: '40HC' }],
  rutas: [],
};
const filas = puertos.map((p, i) => ({
  Origen: p.code, Destino: puertos[(i + 1) % puertos.length].name,
  Agente: 'agente', Naviera: 'NAV',
  'Tarifa 20" (USD)': '1200', 'Tarifa 40" (USD)': '1500',
  'Inicio de la vigencia': '01/10/2026', 'Término de la vigencia': '15/10/2026',
  'Días libres de demoras': '14',
}));

const referencia = prepararImportacion(filas, catalogos);
assert.deepEqual(referencia.errores, []);
assert.equal(referencia.tarifas.length, filas.length * 2);
const ms = Array.from({ length: 5 }, () => {
  const inicio = performance.now();
  const resultado = prepararImportacion(filas, catalogos);
  const duracion = performance.now() - inicio;
  assert.deepEqual(resultado, referencia);
  return Math.round(duracion * 100) / 100;
});
console.log(JSON.stringify({
  node: process.version, filas: filas.length, tarifas: referencia.tarifas.length,
  ms, medianaMs: ms.toSorted((a, b) => a - b)[2],
  sha256: createHash('sha256').update(JSON.stringify(referencia)).digest('hex'),
}));
