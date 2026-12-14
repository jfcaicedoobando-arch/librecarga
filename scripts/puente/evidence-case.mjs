import {appendFileSync} from 'node:fs';
export function verified(id) {
  if (!process.env.PUENTE_CASES) return;
  if(!/^(H(0[1-9]|1[0-3])|cut-(10|11|13|15|16|22|23|30))$/.test(id))throw Error('Caso desconocido');
  appendFileSync(process.env.PUENTE_CASES,id+'\n');
}
