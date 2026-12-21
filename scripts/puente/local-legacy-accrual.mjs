import assert from "node:assert/strict";
import { fixture } from "./local-fixtures.mjs";
import { sql } from "./local-docker.mjs";
import { accrualChecks, accrualSource } from "./local-capabilities.mjs";
import { accrualLines } from "./local-review.mjs";

// Solo para la prueba de actualización gradual. El productor anterior no
// desglosa la cobertura. Primero debe quedar demostrado el rechazo real.
const { company, org } = fixture;
const concept = "83380000-0000-4000-8000-000000000143";
export const legacyProducer = !accrualSource && accrualChecks;

// Las versiones sintéticas siguientes usan la ruta normal de reentrega de
// instantáneas. Nunca se reescribe la versión recibida ni se altera lp_source.
export function prepareSnapshot(amount) {
  assert.ok(legacyProducer && [125, 150].includes(amount));
  const prepared = sql("lc", `WITH proof AS (
    SELECT c.total, public.lp_source(c.organization_id,'accrual_income',c.id::text,l.cutoff) AS d
    FROM public.conceptos_venta c JOIN public.lp_connections l ON l.org=c.organization_id
    WHERE c.id='${concept}' AND c.organization_id='${org}' AND c.total=${amount}
      AND c.moneda='MXN' AND c.proforma_id IS NULL AND c.deleted_at IS NULL
      AND c.descripcion='Devengo de prueba' AND l.state='active'
      AND NOT EXISTS (SELECT FROM public.facturas WHERE organization_id=c.organization_id)
  )
  UPDATE public.lp_outbox q SET payload=proof.d || jsonb_build_object('originalAmount',proof.total,'coveredAmount',0)
    FROM proof WHERE q.source='${concept}' AND q.org='${org}' AND q.kind='accrual_income'
      AND q.status='queued' AND q.payload IS NULL AND proof.d->>'support'=q.source
      AND (proof.d->>'amount')::numeric=proof.total AND proof.d->>'state'='active'
      AND NOT (proof.d ?| ARRAY['originalAmount','coveredAmount'])
    RETURNING q.id`);
  assert.match(prepared, /^[a-f0-9-]{36}$/);
  return prepared;
}

export async function verifyLegacy({ event, shipment, rpc, contador, ok, edge }) {
  assert.ok(legacyProducer);
  assert.equal(event.source, concept);
  assert.equal(event.data.originalAmount, undefined);
  assert.equal(event.data.coveredAmount, undefined);
  const count = () => sql("lp", `SELECT count(*) FROM public.polizas WHERE company_id='${company}'`);
  const before = count();
  const denied = await rpc("lc_review", {
    p_company: company, p_event: event.id, p_action: "approve", p_reason: "Control sin cobertura",
    p_poliza: { fecha: event.data.date, tipo: "DIARIO", concepto: "Devengo de prueba" },
    p_movements: accrualLines(shipment, 125, "Devengo de prueba"),
  }, contador);
  assert.equal(denied.data.message, "LC_ACCRUAL_SUPPORT");
  assert.equal(count(), before);
  assert.equal(sql("lp", `SELECT count(*) FROM public.lc_proposals WHERE id='${event.id}'
    AND company_id='${company}' AND status='pending' AND poliza_id IS NULL`), "1");
  console.log("Productor anterior: rechazo por falta de soporte sin póliza. Continúa el caso sintético con soporte.");
  sql("lc", `SELECT public.lp_enqueue('${org}','accrual_income','${concept}')`);
  const id = prepareSnapshot(125);
  assert.notEqual(id, event.id);
  for (const result of await Promise.all([edge("sync"), edge("sync")])) ok(result, "Enviar instantánea completa");
  assert.equal(count(), before);
  return id;
}
