// LOG-02. Aun para un UUID contabilizado, la sustitución debe constar en el XML de la Bóveda.
import assert from "node:assert/strict";
import { authorization, db, guard } from "./lab.mjs";

const ack = (state) => `
 ack:=lc_receive(l.token_hash,jsonb_build_object(
   'id',gen_random_uuid(),'org',l.org_id,'kind','sale','source',gen_random_uuid(),
   'version',1,'data',evt));
 IF ack->>'status' IS DISTINCT FROM '${state}' THEN RAISE EXCEPTION 'Acuse inesperado %',ack; END IF;`;
const result = db("lp",`${guard}
DO $$
DECLARE
 l lc_links; original lc_proposals; ack jsonb; evt jsonb;
 previous text:='FC112233-0000-4000-8000-000000099999';
 relation text:='<cfdi:CfdiRelacionados TipoRelacion="04"><cfdi:CfdiRelacionado UUID="'||previous||'"/></cfdi:CfdiRelacionados>';
 before_count int;
BEGIN
 ${authorization}
 SELECT * INTO STRICT original FROM lc_proposals WHERE company_id=l.company_id
   AND kind='sale' AND status='approved' AND data->>'reference'='PC724' LIMIT 1;
 SELECT count(*) INTO before_count FROM polizas WHERE company_id=l.company_id;
 evt:=original.data||jsonb_build_object('replacesUuid',lower(previous));
 ${ack("blocked")}
 IF ack->>'reason' NOT LIKE '%sustituido%' THEN RAISE EXCEPTION 'Diagnóstico inesperado %',ack; END IF;
 evt:=evt-'xml';
 UPDATE cfdi_documents SET uuid_relacionado=previous,
   xml_raw=replace(xml_raw,'<cfdi:Emisor',replace(relation,'"04"','"01"')||'<cfdi:Emisor')
   WHERE company_id=l.company_id AND uuid=evt->>'uuid';
 ${ack("blocked")}
 UPDATE cfdi_documents SET xml_raw=replace(xml_raw,'TipoRelacion="01"','TipoRelacion="04"')
   WHERE company_id=l.company_id AND uuid=evt->>'uuid';
 -- La relación 04 sola no prueba la baja del documento original.
${ack("blocked")}
 INSERT INTO cfdi_documents(id,company_id,uuid,fecha,tipo_comprobante,direction,emisor_rfc,emisor_nombre,
   receptor_rfc,receptor_nombre,concepto_principal,moneda,tipo_cambio,total,xml_raw,status_sat,metodo_pago)
 SELECT gen_random_uuid()::text,company_id,previous,fecha-interval '1 day',tipo_comprobante,direction,emisor_rfc,emisor_nombre,
   receptor_rfc,receptor_nombre,concepto_principal,moneda,tipo_cambio,total,replace(replace(xml_raw,relation,''),uuid,previous),'VIGENTE',metodo_pago
 FROM cfdi_documents WHERE company_id=l.company_id AND uuid=evt->>'uuid';
 ${ack("blocked")}
 UPDATE cfdi_documents SET status_sat='CANCELADO' WHERE company_id=l.company_id AND uuid=previous;
 ${ack("linked")}
 IF before_count<>(SELECT count(*) FROM polizas WHERE company_id=l.company_id) THEN
   RAISE EXCEPTION 'Se duplicó la póliza';
 END IF;
END $$; SELECT true`);
assert.equal(result,"t");
console.log("LOG-02 · Sustitución ausente y relación incorrecta bloqueadas. Con relación 04 y original cancelado se vincula sin duplicar.");
