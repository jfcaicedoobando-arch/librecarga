-- Re-submit each stored event using the same identity against the real SQL receiver.
BEGIN;
SET LOCAL statement_timeout='300s';
DO $repeat$
DECLARE co text:='LOCAL_COMPANY'; h text; n int; pass int; changes int;
BEGIN
  SELECT token_hash INTO STRICT h FROM lc_links WHERE company_id=co AND active;
  CREATE TEMP TABLE replay ON COMMIT DROP AS
    SELECT p.id,p.status,p.poliza_id,p.reason,jsonb_strip_nulls(jsonb_build_object('id',p.id,'kind',p.kind,'source',p.source,
     'org',l.org_id,'version',p.version,'recoveryId',p.recovery_id,'data',p.data)) AS msg
    FROM lc_proposals p JOIN lc_links l ON l.company_id=p.company_id AND l.active WHERE p.company_id=co;
  SELECT count(*) INTO n FROM replay;
  SELECT count(*) INTO changes FROM lc_changes WHERE company_id=co;
  IF n=0 OR EXISTS (SELECT FROM lc_proposals p LEFT JOIN cfdi_documents d ON d.company_id=co AND d.uuid=p.data->>'uuid'
      WHERE p.company_id=co AND p.status='linked' AND (d.poliza_id IS NULL OR d.poliza_id IS DISTINCT FROM p.poliza_id))
    THEN RAISE EXCEPTION 'Missing ledger or UUID mismatch'; END IF;
  FOR pass IN 1..10 LOOP
    IF EXISTS(WITH receipts AS MATERIALIZED (SELECT r.*,lc_receive(h,r.msg) ack FROM replay r)
      SELECT FROM receipts WHERE (ack->>'id')::uuid IS DISTINCT FROM id OR ack->>'status' IS DISTINCT FROM status
        OR ack->>'reason' IS DISTINCT FROM reason OR ack->>'poliza_id' IS DISTINCT FROM poliza_id)
      OR (SELECT count(*) FROM lc_proposals WHERE company_id=co)<>n
      OR (SELECT count(*) FROM lc_changes WHERE company_id=co)<>changes
    THEN RAISE EXCEPTION 'Delivery or receipt changed on repetition %',pass; END IF;
  END LOOP;
END $repeat$;
SELECT json_build_object('passes',10,'events',count(*),'sameReceipts',true) FROM replay;
COMMIT;
