import assert from 'node:assert/strict';
import fixtures from './cxcInputValidation.fixtures.json' with { type: 'json' };
import { BodySchema as estado } from '../cxc-estado-cuenta-enviar/bodySchema.ts';
import { BodySchema as recordatorio } from './recordatorio/bodySchema.ts';
import { cxcValidationError } from './cxcInputValidation.ts';

Deno.test('el histórico y los límites abiertos llegan como null a la consulta', () => {
  const cliente_id = '11111111-1111-4111-8111-111111111111';
  for (const [desde, hasta] of [['', ''], [' ', '2026-11-30'], ['2026-11-01', '']]) {
    const parsed = estado.parse({ cliente_id, fecha_desde: desde, fecha_hasta: hasta });
    assert.equal(parsed.fecha_desde, desde.trim() || null);
    assert.equal(parsed.fecha_hasta, hasta.trim() || null);
  }
  assert.equal(estado.safeParse({ cliente_id, fecha_desde: '2026-02-30' }).success, false);
});

Deno.test('CxC: Zod 4 validates the request/data/error fixtures', () => {
  const schemas = { estado, recordatorio };
  for (const fixture of fixtures.cases) {
    const schema = schemas[fixture.schema as keyof typeof schemas];
    const parsed = schema.safeParse(fixture.body, { error: cxcValidationError });
    const actual = parsed.success
      ? { success: true, data: parsed.data }
      : { success: false, details: parsed.error.flatten().fieldErrors };
    assert.deepEqual(JSON.parse(JSON.stringify(actual)), fixture.expected, fixture.name);
  }
});
