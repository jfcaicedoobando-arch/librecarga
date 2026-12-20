// A07. Un cargo aplicado a una liquidación no se revierte al ignorar la cartola.
import assert from "node:assert/strict";
import { org } from "./lib.mjs";
import { scenarios, verifyCommission } from "../regresion19/comisiones-lab.mjs";

const cases = scenarios(`
  UPDATE lp_outbox q SET status='approved',payload=p.cartola||'{"state":"active"}'::jsonb
    FROM previo p WHERE q.org='${org}' AND q.kind='payment' AND q.source=p.fresh->>'support';
  UPDATE lp_outbox q SET status='approved',payload=p.fresh
    FROM previo p WHERE q.org='${org}' AND q.kind='commission_payment' AND q.source=p.fuente AND p.fresh IS NOT NULL;
  SET LOCAL ROLE authenticated;
  UPDATE bbva_movimientos SET estado_conciliacion='Ignorado',motivo_ignorar='Revisión de conciliación'
    WHERE organization_id='${org}' AND hash_dedupe IN ('wf1','wf2');
  RESET ROLE;
  ALTER TABLE previo ADD COLUMN baja jsonb, ADD COLUMN cambio jsonb;
  UPDATE previo SET baja=lp_source('${org}','payment',fresh->>'support','2026-11-01'),
    cambio=lp_source('${org}','commission_payment',fuente,'2026-11-01') WHERE fresh IS NOT NULL;
`);
for (const item of cases.filter(c => c.fresh)) {
  assert.equal(item.baja.state, "cancelled");
  console.log("A07", item.rubro, await verifyCommission(item));
}
