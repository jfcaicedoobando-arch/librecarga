-- Snapshot for a newly created local company. Use artificial counterparties only.
BEGIN;
CREATE TEMP TABLE fixture ON COMMIT DROP AS SELECT MASKED_INPUT input;
DO $local$
DECLARE co text:='LOCAL_COMPANY'; company_rfc text;
BEGIN
  SELECT rfc INTO STRICT company_rfc FROM companies WHERE id=co AND co LIKE 'batch_%';
  IF EXISTS(SELECT FROM polizas WHERE company_id=co) OR EXISTS(SELECT FROM lc_proposals WHERE company_id=co)
    OR EXISTS(SELECT FROM accounts WHERE company_id=co) OR EXISTS(SELECT FROM cfdi_documents WHERE company_id=co)
    THEN RAISE EXCEPTION 'Requires empty lab company'; END IF;
  INSERT INTO accounts(id,company_id,code,name,type,nature,level,is_affectable,sat_group_code,initial_balance)
    SELECT DISTINCT co||c,co,c||'.01',c,'ACTIVO','DEUDORA',1,true,c||'.01',0
    FROM fixture,jsonb_to_recordset(input->'lines') x(c text);
  INSERT INTO polizas(id,company_id,tipo,folio,fecha,ejercicio,periodo,concepto,cfdi_uuid,origin,review_status)
    SELECT co||id,co,tipo,f,d,2026,extract(month from d),'Replay',u,'ADD_AUTO',s
    FROM fixture,jsonb_to_recordset(input->'journals') x(id text,tipo text,f int,d date,u text,s text);
  INSERT INTO poliza_movements(id,poliza_id,account_id,account_code,account_name,cargo,abono,cfdi_uuid)
    SELECT gen_random_uuid()::text,co||x.p,co||c,c||'.01',c,dr,cr,u
    FROM fixture,jsonb_to_recordset(input->'lines') x(p text,c text,dr numeric,cr numeric,u text);
  INSERT INTO cfdi_documents(id,company_id,uuid,fecha,tipo_comprobante,direction,emisor_rfc,emisor_nombre,
    receptor_rfc,receptor_nombre,concepto_principal,moneda,tipo_cambio,total,xml_raw,status_sat,metodo_pago,poliza_id,folio)
    SELECT co||u,co,u,d,kind,dir,CASE WHEN dir='EMITIDO' THEN company_rfc ELSE 'CCC010101CC1' END,'A',
      CASE WHEN dir='RECIBIDO' THEN company_rfc ELSE 'CCC010101CC1' END,'B','Replay',cur,coalesce(rate,1),a,'<doc/>',s,method,co||x.p,coalesce(x.ref,'')
    FROM fixture,jsonb_to_recordset(input->'docs') x(u text,d date,kind text,dir text,cur text,rate numeric,a numeric,s text,method text,p text,ref text);
END $local$;
COMMIT;
