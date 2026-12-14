// Después del recorrido de venta, cobro y factura extranjera. No conservar cambios de prueba.
import assert from "node:assert/strict";
import { assertLocalDocker, containerName, docker, net, sql } from "./local-docker.mjs";
import { fixture } from "./local-fixtures.mjs";
assertLocalDocker();
assert.equal(net, "pc-puente-interno");
assert.equal(docker(["network", "inspect", net, "--format", "{{.Internal}}"]).stdout.trim(), "true");
for (const key of ["lc","lp"]) {
  const networks = docker(["inspect","--format","{{json .NetworkSettings.Networks}}",containerName(key,"db")]).stdout;
  assert.deepEqual(Object.keys(JSON.parse(networks)), [net]);
  assert.equal(sql(key,"SHOW cron.launch_active_jobs"),"off");
}
const {org,company}=fixture;
const sale="83380000-0000-4000-8000-000000000723";
const lc = (query) => docker(["exec","-i",containerName("lc","db"),"psql","-U","postgres","-d","postgres",
  "-XqAt","-v","ON_ERROR_STOP=1"], {input:"BEGIN;\n"+query+"\nROLLBACK;"}).stdout.trim();
const literal = value => "'" + JSON.stringify(value).replaceAll("'","''") + "'::jsonb";
const before = () => [
  sql("lp",`SELECT count(*),lc_balances('${company}','2026-11-30')-'accounts' FROM polizas WHERE company_id='${company}'`),
  sql("lc",`SELECT count(*),lp_balances('${org}','2026-11-30') FROM lp_outbox WHERE org='${org}'`),
];
const initial=before();
const [rep,receipt,without,confirmed] = lc(`
  SELECT lp_source(organization_id,'rep',id::text,'2026-11-01')-'_xml' FROM pagos_factura
    WHERE organization_id='${org}' AND factura_id='${sale}' AND estado_rep='Cancelado';
  SELECT lp_source(organization_id,'receipt',id::text,'2026-11-01') FROM pagos_factura
    WHERE organization_id='${org}' AND factura_id='${sale}' AND estado_rep='Cancelado';
  UPDATE pagos_factura SET deleted_at='2026-11-27 18:00:00+00'
    WHERE organization_id='${org}' AND factura_id='${sale}' AND estado_rep='Cancelado';
  UPDATE facturas SET estado='Cancelada',cancelado_en='2026-11-29 18:00:00+00'
    WHERE organization_id='${org}' AND id='${sale}';
  SELECT lp_source(organization_id,'sale',id::text,'2026-11-01')-'_xml' FROM facturas WHERE id='${sale}';
  UPDATE facturas SET cancellation_status='accepted' WHERE organization_id='${org}' AND id='${sale}';
  SELECT lp_source(organization_id,'sale',id::text,'2026-11-01')-'_xml' FROM facturas WHERE id='${sale}';
`).split(/\r?\n/).map(row=>JSON.parse(row));
assert.equal(rep.cancelledOn,"2026-11-16");
assert.equal(rep.fiscalCancellationConfirmed,true);
assert.equal(receipt.cancelledOn,rep.cancelledOn);
assert.equal(receipt.fiscalCancellationConfirmed,undefined);
assert.equal(without.fiscalCancellationConfirmed,undefined);
assert.equal(confirmed.fiscalCancellationConfirmed,true);
assert.equal(confirmed.cancelledOn,"2026-11-29");
sql("lp",`BEGIN;
DO $checks$
DECLARE
  p lc_proposals; l lc_links; event jsonb; acknowledgement jsonb; correction jsonb;
  h jsonb:='{"tipo":"DIARIO","fecha":"2026-11-29","concepto":"Prueba de baja fiscal"}';
  v bigint; event_id uuid; rows_before int;
BEGIN
  SELECT * INTO STRICT l FROM lc_links WHERE company_id='${company}' AND org_id='${org}' AND active;
  SELECT * INTO STRICT p FROM lc_proposals WHERE company_id=l.company_id AND kind='sale'
      AND source='${sale}' AND status='approved' ORDER BY version DESC LIMIT 1;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',p.reviewed_by,'role','authenticated')::text,true);
  SELECT count(*) INTO rows_before FROM polizas WHERE company_id=l.company_id;
  SELECT max(version)+1 INTO v FROM lc_proposals WHERE company_id=l.company_id;
  event:=jsonb_build_object('org',l.org_id,'kind','sale','source',p.source);
  FOR correction IN SELECT value FROM jsonb_array_elements(jsonb_build_array(
      ${literal(without)}, ${literal(confirmed)}||'{"amount":150}', ${literal(confirmed)}||'{"rfc":"CCC010101CCC"}',
      p.data||'{"method":"PUE"}',p.data||'{"date":"2026-11-18"}',p.data||'{"issue":"Distribución incompleta"}')) LOOP
    acknowledgement:=lc_receive(l.token_hash,event||jsonb_build_object('id',gen_random_uuid(),'version',v,'data',correction));
    IF acknowledgement->>'status' IS DISTINCT FROM 'blocked' THEN RAISE EXCEPTION 'Se esperaba bloqueo: %', acknowledgement; END IF;
    v:=v+1;
  END LOOP;
  event_id:=gen_random_uuid();
  event:=event||jsonb_build_object('id',event_id,'version',v,'data',${literal(confirmed)});
  acknowledgement:=lc_receive(l.token_hash,event);
  IF acknowledgement->>'status' IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'Baja válida no revisable: %',acknowledgement; END IF;
  BEGIN
    PERFORM lc_review(l.company_id,event_id,'approve',NULL,h||'{"fecha":"2026-11-02"}','[]');
    RAISE EXCEPTION 'Reversión anticipada';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_REVERSAL_DATE' THEN RAISE; END IF; END;
  IF (SELECT count(*) FROM polizas WHERE company_id=l.company_id)<>rows_before THEN RAISE EXCEPTION 'Impacto antes de aprobar'; END IF;
  PERFORM lc_review(l.company_id,event_id,'approve',NULL,h,'[]');
  IF NOT EXISTS(SELECT FROM cfdi_documents WHERE company_id=l.company_id AND uuid=p.data->>'uuid'
      AND status_sat='CANCELADO' AND poliza_id IS NULL) THEN RAISE EXCEPTION 'Estado fiscal tras la baja'; END IF;
  IF lc_receive(l.token_hash,event)->>'status' IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'Reintento'; END IF;
  v:=v+1;
  acknowledgement:=lc_receive(l.token_hash,event||jsonb_build_object('id',gen_random_uuid(),'version',v,
    'data',(event->'data')||'{"amount":150}'));
  IF acknowledgement->>'status' IS DISTINCT FROM 'blocked' OR acknowledgement->>'poliza_id' IS NOT NULL
    THEN RAISE EXCEPTION 'Acuse incorrecto de baja discrepante después de aprobar'; END IF;
  acknowledgement:=lc_receive(l.token_hash,event||jsonb_build_object('id',gen_random_uuid(),'version',v+1,'data',p.data));
  IF acknowledgement->>'status' IS DISTINCT FROM 'blocked' OR acknowledgement->>'poliza_id' IS NOT NULL
    OR (SELECT count(*) FROM polizas WHERE company_id=l.company_id)<>rows_before+1
    THEN RAISE EXCEPTION 'Reactivación de póliza revertida'; END IF;
END $checks$;
ROLLBACK;`);
assert.deepEqual(before(),initial);
console.log("P1-01 a P1-04 y P2-04. Baja fiscal LC → LP, fechas, discrepancias, aprobación y reintentos OK.");
