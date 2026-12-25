-- Replay the native origin payloads, including the unresolved billing relationships.
BEGIN;
SET LOCAL statement_timeout='120s';
CREATE TEMP TABLE fixture AS SELECT value AS event FROM jsonb_array_elements(MASKED_INPUT);
CREATE TEMP TABLE report(stats jsonb);
DO $test$
DECLARE
  actor uuid:=gen_random_uuid(); org uuid:=gen_random_uuid(); co text:='accrual_'||org;
  h text:=md5(co)||md5(co); company_rfc text:='XAXX010101001';
BEGIN
  INSERT INTO auth.users(id,email) VALUES(actor,actor||'@example.test');
  INSERT INTO organizations(id,name,owner_user_id) VALUES(co,'Replay',actor);
  INSERT INTO companies(id,user_id,organization_id,name,rfc,regimen_fiscal,codigo_postal)
    VALUES(co,actor,co,'Replay',company_rfc,'601','64000');
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
  PERFORM lc_set_enabled(co,true);
  INSERT INTO lc_links(company_id,org_id,rfc,cutoff,token_hash) VALUES(co,org,company_rfc,'2026-01-01',h);
  UPDATE fixture SET event=event||jsonb_build_object('org',org);
  CREATE TEMP TABLE first_pass AS SELECT event,lc_receive(h,event) ack FROM fixture;
  IF EXISTS (SELECT FROM first_pass WHERE ack->>'status' IS DISTINCT FROM
    CASE WHEN event#>>'{data,state}'='pending' THEN 'blocked' ELSE 'pending' END OR ack->>'poliza_id' IS NOT NULL) THEN
    RAISE EXCEPTION 'Unexpected receipt: %',(SELECT jsonb_agg(t) FROM (SELECT event->>'kind',event#>>'{data,state}',ack->>'status',count(*)
      FROM first_pass GROUP BY 1,2,3) t);
  END IF;
  IF EXISTS (SELECT FROM first_pass WHERE lc_receive(h,event) IS DISTINCT FROM ack) OR
      (SELECT count(*) FROM lc_proposals WHERE company_id=co)<>(SELECT count(*) FROM fixture) OR
      EXISTS (SELECT FROM polizas WHERE company_id=co) THEN
    RAISE EXCEPTION 'Receipt changed, duplicated or posted';
  END IF;
  INSERT INTO report SELECT jsonb_build_object('received',count(*),'blocked',count(*) FILTER(WHERE ack->>'status'='blocked'),
    'pending',count(*) FILTER(WHERE ack->>'status'='pending'),'repeated',count(*),'posted',0) FROM first_pass;
END $test$;
SELECT stats FROM report;
ROLLBACK;
