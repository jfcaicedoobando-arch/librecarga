// Ejecutar con Bun en el laboratorio pc-puente-interno desde LibreCarga. No persiste los ensayos.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {assertLocalDocker, containerName,docker,net} from '../../local-docker.mjs';
import {buildLibreCargaProposal as build} from '../../../../../LibrePaq/src/lib/librecarga/propuesta.ts';
import {readFileSync} from 'node:fs';
import {supplierRepScope, checkRepApplications} from '../../../../../LibrePaq/src/lib/librecarga/rep.ts';
assertLocalDocker();
assert.equal(net,"pc-puente-interno");
assert.equal(docker(["network","inspect","--format","{{.Internal}}",net]).stdout.trim(),"true");
for(const key of ["lc","lp"]) {
 const links=docker(["inspect","--format","{{json .NetworkSettings.Networks}}",containerName(key,"db")]).stdout;
 assert.deepEqual(Object.keys(JSON.parse(links)),[net]);
}
const db=(key,input)=>JSON.parse(docker(["exec","-i",containerName(key,"db"),"psql","-U",key==="lc"?"postgres":"supabase_admin",
  "-d","postgres","-XqAt","-v","ON_ERROR_STOP=1"],{input:"BEGIN;\n"+input+";\nROLLBACK;"}).stdout.trim());
// También permite ensayar la migración antes de instalarla en el laboratorio.
const previous = db("lc", "SELECT to_jsonb(to_regprocedure('public.lp_enrich_fx(uuid,text,text,date,jsonb)') IS NULL)");
const candidate0167 = previous ? readFileSync(new URL('../../../../drizzle/migrations/0167_librepaq_valuacion_pagos.sql', import.meta.url),'utf8') : "";
const before0171 = db("lc", "SELECT to_jsonb(to_regprocedure('public.lp_refresh_advance_rounding()') IS NULL)");
const candidate = candidate0167 + (before0171 ? readFileSync(new URL('../../../../drizzle/migrations/0171_librepaq_centavo_anticipo.sql', import.meta.url),'utf8') : "");
assert.equal(db("lc",candidate+`
 SELECT to_jsonb(bool_or(has_function_privilege(r,'public.lp_enrich_fx(uuid,text,text,date,jsonb)','EXECUTE')
          OR has_function_privilege(r,'public.lp_enrich_fx_before_0170(uuid,text,text,date,jsonb)','EXECUTE')
          OR has_function_privilege(r,'public.lp_refresh_advance_rounding()','EXECUTE')))
 FROM unnest(array['anon','authenticated','service_role']) AS r`),false);
const begin=candidate + `
CREATE FUNCTION pg_temp.fx_source(o uuid,k text,i text,c date) RETURNS jsonb LANGUAGE sql AS $$
 SELECT ${previous?"public.lp_enrich_fx(o,k,i,c,public.lp_source(o,k,i,c))":"public.lp_source(o,k,i,c)"}
$$;
` + `CREATE TEMP TABLE samples(key text, value jsonb);
DO $$
DECLARE
 sender uuid:='83380000-0000-4000-8000-000000000001'; doc uuid:='83380000-0000-4000-8000-000000000827'; supplier uuid:='83380000-0000-4000-8000-000000000824'; category uuid:='83380000-0000-4000-8000-000000000826';
 reviewer uuid; bank uuid:=gen_random_uuid(); p uuid; x jsonb; a anticipos_proveedor; ap anticipos_aplicaciones; d2 uuid; day0 date:='2026-11-26'; cutoff date:='2026-11-01';
BEGIN
 SELECT user_id INTO STRICT reviewer FROM organization_members WHERE organization_id=sender AND role='admin_org';
 INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(bank,sender,'USD Workflow','BBVA','USD',50000,'2026-11-01');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',reviewer,'role','authenticated')::text,true);
`,end=`END $$;
SELECT jsonb_object_agg(key,value) FROM samples;`;
const company="pc_empresa_a";
const catalog = () => db("lp", `SELECT jsonb_build_object(
  'accounts',(SELECT jsonb_agg(jsonb_build_object('companyId',company_id,'id',id,'code',code,'name',name,
    'currency',currency,'isAffectable',is_affectable,'nature',nature,'type',type,'satGroupCode',sat_group_code))
    FROM accounts WHERE company_id='${company}'),
  'mappings',(SELECT jsonb_agg(to_jsonb(m)) FROM lc_mappings m WHERE company_id='${company}'))`);
const accounts=(c,k,id,code,currency,type='ACTIVO',nature='DEUDORA',name=id)=>{
 // La vista previa del REP y su aprobación SQL usan la misma cuenta fiscal.
 c.accounts.push({id,code,currency,type,nature,companyId:company,name,satGroupCode:code.slice(0,3)+'.01',isAffectable:true});
 if (!k) return;
 c.mappings=c.mappings.filter(m=>m.key!==k);
 c.mappings.push({company_id:company,key:k,account_id:id});
};
const proposal=(kind,d,c,source,documents)=>build({kind,data:d,source,company_id:company,status:'pending'},{...c,companyId:company,companyRfc:'PCO010101AA1',locked:false,options:{date:d.date},parties:[],documents});
const literal=value=>"'"+JSON.stringify(value).replaceAll("'","''")+"'::jsonb";
const fx=(c)=>{ accounts(c,'role:fx_loss','qa_fx_loss','701-80-003','MXN','GASTOS'); accounts(c,'role:fx_gain','qa_fx_gain','702-80-003','MXN','INGRESOS','ACREEDORA'); };
function approve(c,events,documents=[],after='') {
let q=`CREATE TEMP TABLE qa_posted (id text PRIMARY KEY);`;
for(const t of c.accounts.filter(a=>a.id.startsWith('qa_'))){
 const k=c.mappings.find(m=>m.account_id===t.id)?.key;
 q+=`INSERT INTO accounts(id,company_id,code,name,type,nature,level,sat_group_code,currency,is_affectable) VALUES
 ('${t.id}','${company}','${t.code}','${t.name}','${t.type}','${t.nature}',3,'${t.satGroupCode}','${t.currency}',true);`;
 if(k) q+=`INSERT INTO lc_mappings(company_id,key,account_id) VALUES ('${company}','${k}','${t.id}') ON CONFLICT(company_id,key) DO UPDATE SET account_id=excluded.account_id;\n`;
}
q+=`DO $$ DECLARE l lc_links; e uuid; ack jsonb;
BEGIN
 SELECT * INTO STRICT l FROM lc_links WHERE company_id='${company}' AND active;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',user_id,'role','authenticated')::text,true) FROM companies WHERE id=l.company_id;
`;
// La revisión SQL contrasta las mismas facturas vigentes que la vista previa.
for(const d of documents){
 q+=`INSERT INTO public.cfdi_documents(id,company_id,uuid,fecha,tipo_comprobante,direction,emisor_rfc,emisor_nombre,
     receptor_rfc,receptor_nombre,concepto_principal,moneda,tipo_cambio,total,xml_raw,metodo_pago,status_sat)
   VALUES('${d.uuid}',l.company_id,'${d.uuid}','2026-11-15','I','RECIBIDO','${d.emisorRfc}','Proveedor',
     l.rfc,'Empresa','Flete','${d.moneda}',${d.tipoCambio},${d.total},'<test-invoice/>','PPD','VIGENTE');`;
}
for(const [kind,source,d] of events){
 const plan=proposal(kind,d,c,source,documents);
 q+=`e:=gen_random_uuid();
 FOR attempt IN 1..2 LOOP
   PERFORM lc_receive(l.token_hash,jsonb_build_object('id',e,'org',l.org_id,'kind','${kind}','source','${source}','version',1,'data',${literal(d)}));
   ack:=lc_review(l.company_id,e,'approve',NULL,${literal(plan.poliza)},${literal(plan.movements)});
   INSERT INTO qa_posted VALUES(ack->>'poliza_id') ON CONFLICT DO NOTHING;
   IF ack->>'status' IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'Fallo aprobación'; END IF;
 END LOOP;
`;
}
q+=after+`END $$;
SELECT jsonb_object_agg(account_id,jsonb_build_array(mx,me)) FROM (
 SELECT account_id,sum(cargo-abono) mx,sum(cargo_me-abono_me) me FROM poliza_movements WHERE account_id LIKE 'qa_%' OR poliza_id IN (SELECT id FROM qa_posted) GROUP BY account_id
) sub;`;
return db('lp',q);
}
// Simular el XML ya interpretado en Bóveda y aprobar el REP después del pago.
function fiscalApproval(c,p,rep,documents,events) {
 const fiscal=randomUUID().toUpperCase();
 const details={companyId:company,direction:'RECIBIDO',statusSat:'VIGENTE',
   emisorRfc:'AAA010101AAA',receptorRfc:'PCO010101AA1',fecha:p.data.date};
 accounts(c,'clearing:payment','qa_clear','106-55-555','MXN');
 accounts(c,null,'qa_tax','118-01-001','MXN','ACTIVO','DEUDORA','IVA acreditable pagado');
 accounts(c,null,'qa_pending','119-01-001','MXN','ACTIVO','DEUDORA','IVA pendiente de acreditar');
 const cfdi={...rep,...details,uuid:fiscal,tipoComprobante:'P',subtotal:31896.55,ivaTrasladado:5103.45,
   descuento:0,isrRetenido:0,ivaRetenido:0};
 const plan=build(p,{...c,companyId:company,companyRfc:details.receptorRfc,cfdi,locked:false,parties:[],
   documents:documents.map(d=>({...d,...details,tipoComprobante:'I'})),options:{date:p.data.date,repUuid:fiscal}});
 const receive=Object.entries(events).map(([source,data])=>`
 PERFORM lc_receive(l.token_hash,jsonb_build_object('id',gen_random_uuid(),'org',l.org_id,
    'kind','rep','source','${source}','version',1,'data',${literal(data)}));`).join('\n');
 return `INSERT INTO public.cfdi_documents(id,company_id,uuid,fecha,tipo_comprobante,direction,emisor_rfc,emisor_nombre,
    receptor_rfc,receptor_nombre,concepto_principal,moneda,tipo_cambio,total,xml_raw,uuid_relacionado,related_docs)
   VALUES('${fiscal}',l.company_id,'${fiscal}','${p.data.date}','P','RECIBIDO','${details.emisorRfc}','Proveedor',
     l.rfc,'Empresa','Pago','MXN',1,37000,'<test-rep/>','${p.data.relatedUuid}',${literal(rep.relatedDocs)});
 ${receive}
 SELECT id INTO STRICT e FROM public.lc_proposals WHERE company_id=l.company_id AND kind='rep' AND source='${p.source}';
 FOR attempt IN 1..2 LOOP
   ack:=lc_review(l.company_id,e,'approve',NULL,${literal(plan.poliza)},${literal(plan.movements)});
   IF ack->>'status' IS DISTINCT FROM 'approved' OR
      (SELECT count(*) FROM public.lc_proposals WHERE company_id=l.company_id AND kind='rep'
        AND poliza_id=ack->>'poliza_id' AND status IN ('approved','linked'))<>${documents.length}
     THEN RAISE EXCEPTION 'Fallo vinculación REP'; END IF;
 END LOOP;
 `;
}
for(const rate of [19.5,17.5]) {
const ant=db('lc',begin+` INSERT INTO tipos_cambio_dof(fecha,usd_mxn,eur_mxn,origen) VALUES(day0,${rate},21.0,'manual');
 INSERT INTO proveedor_facturas(organization_id,proveedor_id,categoria_presupuesto_id,folio_proveedor,moneda,subtotal,iva,total,
    estado,estado_aprobacion,fecha_emision)
 VALUES(sender,supplier,category,'WF-ADV-1','MXN',${100*rate},0,${100*rate},'Vigente','aprobada','2026-11-15') RETURNING id INTO d2;
 SET LOCAL ROLE authenticated;
 a:=registrar_anticipo_proveedor(supplier,100,'USD','2026-11-05',18.50,'Transferencia','W-ADV',bank);
 ap:=aplicar_anticipo_a_factura(a.id,d2,100,day0);
 RESET ROLE;
 INSERT INTO samples VALUES('advance',pg_temp.fx_source(sender,'advance',a.id::text,cutoff));
 INSERT INTO samples VALUES('advance_apply',pg_temp.fx_source(sender,'advance_apply',ap.id::text,cutoff));
 INSERT INTO samples VALUES('remaining',to_jsonb(lp_open_at(sender,'purchase',d2,day0)));

 INSERT INTO samples VALUES('sourceA',to_jsonb(a.id)), ('sourceAp',to_jsonb(ap.id));`+end);
const c=catalog();
fx(c);
accounts(c,'bank:'+ant.advance.bankId,'qa_bank','102-12-754','USD');
accounts(c,'role:advance_supplier','qa_advance','120-12-754','USD');
accounts(c,'party:supplier:'+ant.advance.thirdParty,'qa_payable','201-12-754','MXN','PASIVO','ACREEDORA');

const ledger=approve(c,[['advance',ant.sourceA,ant.advance],['advance_apply',ant.sourceAp,ant.advance_apply]]);
assert.equal(ant.remaining,0);
assert.equal(ant.advance_apply.advanceRate,18.5);
assert.deepEqual(ledger.qa_advance,[0,0]);
assert.deepEqual(ledger.qa_bank,[-1850,-100]);
assert.equal(ledger.qa_payable[0],100*rate);
assert.equal(ledger.qa_fx_gain?.[0]??0,rate>18.5?-100:0);
assert.equal(ledger.qa_fx_loss?.[0]??0,rate<18.5?100:0);
console.log('FIN-05',rate,'OK');
}
for(const [split,rate] of [[false,18.5],[true,18.5],[false,19.5]]) {
 const sample=db('lc',begin+`
 DECLARE
   later uuid;
   earlier uuid;
   second_doc uuid;
 BEGIN
   INSERT INTO proveedor_facturas(organization_id,proveedor_id,categoria_presupuesto_id,folio_proveedor,moneda,
     tipo_cambio_usd,subtotal,iva,total,estado,estado_aprobacion,fecha_emision)
   VALUES(sender,supplier,category,'WF-ADV-FIRST','USD',${rate},${split?50.01:100},0,${split?50.01:100},
     'Vigente','aprobada','2026-11-15') RETURNING id INTO d2;
   IF ${split} THEN
     INSERT INTO proveedor_facturas(organization_id,proveedor_id,categoria_presupuesto_id,folio_proveedor,moneda,
       tipo_cambio_usd,subtotal,iva,total,estado,estado_aprobacion,fecha_emision)
     VALUES(sender,supplier,category,'WF-ADV-LAST','USD',${rate},49.99,0,49.99,
       'Vigente','aprobada','2026-11-15') RETURNING id INTO second_doc;
   ELSE second_doc:=d2; END IF;
   SET LOCAL ROLE authenticated;
   a:=registrar_anticipo_proveedor(supplier,100,'USD','2026-11-05',18.50,'Transferencia','W-PART',bank);
   ap:=aplicar_anticipo_a_factura(a.id,second_doc,49.99,day0);
   RESET ROLE;
   later:=ap.id;
   x:=pg_temp.fx_source(sender,'advance_apply',later::text,cutoff);
   IF (x->>'advanceMxn')::numeric IS DISTINCT FROM 924.81 THEN RAISE EXCEPTION 'Baja parcial incorrecta'; END IF;
   UPDATE lp_outbox SET status='pending',payload=x WHERE org=sender AND kind='advance_apply' AND source=later::text;
   SET LOCAL ROLE authenticated;
   ap:=aplicar_anticipo_a_factura(a.id,d2,50.01,day0-1);
   RESET ROLE;
   earlier:=ap.id;
   IF (SELECT count(*) FROM lp_outbox WHERE org=sender AND kind='advance_apply' AND source=later::text
     AND status='queued' AND payload IS NULL)<>1 THEN RAISE EXCEPTION 'Falta reenviar la parcialidad afectada'; END IF;
   IF (SELECT saldo_disponible FROM anticipos_proveedor WHERE id=a.id)<>0
      OR lp_open_at(sender,'purchase',d2,day0)<>0 OR lp_open_at(sender,'purchase',second_doc,day0)<>0
     THEN RAISE EXCEPTION 'Saldo residual de anticipo o factura en LibreCarga'; END IF;
   INSERT INTO samples VALUES
     ('advance',pg_temp.fx_source(sender,'advance',a.id::text,cutoff)),
     ('first',pg_temp.fx_source(sender,'advance_apply',earlier::text,cutoff)),
     ('last',pg_temp.fx_source(sender,'advance_apply',later::text,cutoff)),
     ('sourceA',to_jsonb(a.id)),('sourceFirst',to_jsonb(earlier)),('sourceLast',to_jsonb(later));
 END;
 `+end);
 const c=catalog();
 fx(c);
 accounts(c,'role:rounding','qa_round','601-12-754','MXN','GASTOS');
 accounts(c,'bank:'+sample.advance.bankId,'qa_bank','102-12-754','USD');
 accounts(c,'role:advance_supplier','qa_advance','120-12-754','USD');
 accounts(c,'party:supplier:'+sample.advance.thirdParty,'qa_payable','201-12-754','USD','PASIVO','ACREEDORA');
 const ledger=approve(c,[
   ['advance',sample.sourceA,sample.advance],
   ['advance_apply',sample.sourceFirst,sample.first],
   ['advance_apply',sample.sourceLast,sample.last],
 ]);
 assert.equal(sample.first.advanceMxn,925.18);
 assert.equal(sample.last.advanceMxn,undefined);
 assert.deepEqual(ledger.qa_bank,[-1850,-100]);
 assert.deepEqual(ledger.qa_advance,[0,0]);
 assert.deepEqual(ledger.qa_payable,[rate*100+(split?0.01:0),100]);
 assert.equal(ledger.qa_round?.[0]??0,split?-0.01:0);
 assert.equal(ledger.qa_fx_gain?.[0]??0,rate===18.5?0:-100);
 assert.equal(ledger.qa_fx_loss,undefined);
 console.log('FIN-05 parcialidades y retroactividad',split?'2 facturas':'1 factura',rate,'OK');
}
for (const [mon,amount,bankMon,rate] of [
 ['USD',100,'USD',18.5],['MXN',1950,'MXN',19.50],['USD',100,'USD',19.50],['USD',100,'USD',17.50],
 ['MXN',1950,'USD',19.50],['USD',100,'MXN',19.50],
]) {
 const s=db('lc',begin.replace("'USD Workflow','BBVA','USD'","'USD Workflow','BBVA','"+bankMon+"'")+`
 SET LOCAL ROLE authenticated;
 x:=registrar_pago_proveedor_atomico(doc,day0,${amount},'${mon}','Transferencia','WFX', bank,'',${rate});
 RESET ROLE;
 SELECT id INTO STRICT p FROM pagos_proveedor WHERE referencia='WFX' AND organization_id=sender;
 INSERT INTO samples VALUES('bankD',(SELECT to_jsonb(cargo) FROM bbva_movimientos WHERE pago_proveedor_id=p));
 INSERT INTO samples VALUES('payment', pg_temp.fx_source(sender,'payment',p::text,cutoff));
 INSERT INTO samples VALUES('amount',to_jsonb(lp_open_at(sender,'purchase',doc,day0)));
 INSERT INTO samples VALUES('source',to_jsonb(p));
 IF '${mon}'<>'${bankMon}' THEN
    x:=pg_temp.fx_source(sender,'payment',p::text,cutoff);
    IF public.lp_enrich_fx(gen_random_uuid(),'payment',p::text,cutoff,x)->>'issue' IS NULL
      OR public.lp_enrich_fx(sender,'payment',p::text,cutoff,x||jsonb_build_object('amount',1))->>'issue' IS NULL THEN
      RAISE EXCEPTION 'Se aceptó una valuación sin movimiento bancario válido';
    END IF;
 END IF;
`+end);
 const c=catalog();
 fx(c);
 accounts(c,'bank:'+s.payment.bankId,'qa_bank','102-12-754',bankMon);

 // La factura de la demo ya está aprobada. Aplicar a su auxiliar real (A03).
 assert.equal(c.mappings.find(m=>m.key==='party:supplier:'+s.payment.thirdParty)?.account_id,'pc_cxp_ext827');
 const delta=(rate-18.50)*100;
 assert.equal(s.payment.fx??0,delta);
 assert.equal(s.amount,1900);
 assert.equal(s.bankD,bankMon==='USD'?100:100*rate);
 if (bankMon!==mon) {
   assert.equal(s.payment.bankCurrency,bankMon);
   assert.equal(s.payment.bankAmount,s.bankD);
   assert.equal(s.payment.bankRate,bankMon==='USD'?rate:1);
 } else assert.equal(s.payment.bankCurrency,undefined);
 const ledger=approve(c,[['payment',s.source,s.payment]]);
 assert.equal(ledger.qa_bank[0],-100*rate);
 if(bankMon==='USD') assert.equal(ledger.qa_bank[1],-100);
 assert.equal(ledger.pc_cxp_ext827[0],1850);
 assert.equal(ledger.qa_fx_gain?.[0]??0,Math.min(0,delta));
 assert.equal(ledger.qa_fx_loss?.[0]??0,Math.max(0,delta));
 console.log(bankMon===mon?'FIN-08':'TES-01',mon,amount,rate,'Banco',bankMon,'OK');
}
for (const [amounts,rounding,rate,mixed] of [[[50,1950],0,18.50],[[50.01,1949.99],-0.01,18.50],[[50.01,100.01,150.01,1699.97],-0.02,18.50],[[50,1950],0,17.50,true]]) {
 const data=db('lc',begin+`
 DECLARE total numeric:=0; amount numeric; r jsonb:='[]'; list numeric[]:=ARRAY[${amounts.join(',')}]; batch uuid; mixed_doc boolean; document_amount numeric;
 BEGIN
 supplier:=gen_random_uuid();
 INSERT INTO proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor)
 VALUES(supplier,sender,'Prueba lote nacional','Logistico','Naviera','Nacional');
 FOREACH amount IN ARRAY list LOOP
    total:=total+amount; d2:=gen_random_uuid();
    mixed_doc:=${Boolean(mixed)} AND amount=50;
    document_amount:=CASE WHEN mixed_doc THEN amount*18.50 ELSE amount END;
    INSERT INTO proveedor_facturas(id,organization_id,proveedor_id,categoria_presupuesto_id,folio_proveedor,moneda,subtotal,iva,total,estado,estado_aprobacion,fecha_emision,uuid_fiscal,archivo_xml_url,rfc_proveedor,tipo_cambio_usd)
    VALUES(d2,sender,supplier,category,'WF-LOTE-'||amount,(CASE WHEN mixed_doc THEN 'MXN' ELSE 'USD' END)::moneda,round(document_amount/1.16,2),document_amount-round(document_amount/1.16,2),document_amount,'Vigente','aprobada','2026-11-15',gen_random_uuid(),sender||'/cfdi/'||d2||'/file.xml','AAA010101AAA',CASE WHEN NOT mixed_doc THEN ${rate} ELSE 1 END);
    r:=r||jsonb_build_array(jsonb_build_object('factura_id',d2,'monto',amount));
 END LOOP;
 SET LOCAL ROLE authenticated;
 batch:=registrar_pago_proveedor_lote(jsonb_build_object('proveedor_id',supplier,'fecha_pago',day0,'moneda','USD','tipo_cambio_usd',18.50,'importe_recibido',total,'cuenta_bancaria_id',bank,'renglones',r,'referencia','WF-lote'));
 RESET ROLE;
 SELECT id INTO p FROM pagos_proveedor WHERE lote_id=batch ORDER BY id limit 1;
 INSERT INTO samples VALUES('pay',pg_temp.fx_source(sender,'payment','lot:'||batch,cutoff)),('source',to_jsonb('supplier:'||p)),('rep',pg_temp.fx_source(sender,'rep','supplier:'||p,cutoff));
 INSERT INTO samples SELECT 'events',jsonb_object_agg('supplier:'||id,pg_temp.fx_source(sender,'rep','supplier:'||id,cutoff))
    FROM pagos_proveedor WHERE lote_id=batch AND organization_id=sender;
 END;
`+end);
 const c=catalog(); fx(c);
 accounts(c,'bank:'+data.pay.bankId,'qa_bank','102-12-754','USD');
 accounts(c,'role:rounding','qa_round','601-12-754','MXN','GASTOS');
 accounts(c,'party:supplier:'+data.pay.thirdParty,'qa_payable','201-12-754','USD','PASIVO','ACREEDORA');
 const docs=data.pay.applications.map(a=>({companyId:company,uuid:a.uuid,direction:'RECIBIDO',statusSat:'VIGENTE',metodoPago:'PPD',moneda:a.currency,tipoCambio:a.rate,
   tipoComprobante:'I',total:a.applied,emisorRfc:'AAA010101AAA',receptorRfc:'PCO010101AA1'}));
 const rep={moneda:'MXN',tipoCambio:1,total:37000,relatedDocs:data.pay.applications.map(a=>({idDocumento:a.uuid,numParcialidad:1,monedaDr:a.currency,impPagado:a.applied,equivalenciaDr:a.currency==='USD'?1:18.5,pagoMoneda:'USD',pagoTipoCambio:18.5,fechaPago:data.pay.date}))};
 const p={kind:'rep',data:data.rep,source:data.source,company_id:company,status:'blocked'};
 const source='lot:'+data.rep.supplierBatch.id;

 const fiscal=fiscalApproval(c,p,rep,docs,data.events);
 const ledger=approve(c,[['payment',source,data.pay]],docs,fiscal);
 assert.equal(ledger.qa_tax[0],5103.45);
 assert.equal(ledger.qa_pending[0],-5103.45);
 assert.equal(ledger.qa_clear,undefined);
 assert.equal(ledger.qa_round?.[0]??0,rounding);
 assert.equal(ledger.qa_fx_loss?.[0]??0,mixed?1950:0);
 assert.equal(ledger.qa_fx_gain,undefined);
 assert.equal(ledger.qa_payable[0],37000-rounding-(mixed?1950:0));
 assert.deepEqual(ledger.qa_bank,[-37000,-2000]);
 const scope=supplierRepScope(p,rep);
 checkRepApplications(rep,scope);
 rep.relatedDocs[0].impPagado+=0.19;
 rep.relatedDocs[1].impPagado-=0.19;
 assert.throws(()=>checkRepApplications(rep,scope),/centavo/);
 console.log('FIN-09',amounts,'OK');
}
