// Ejecutar con Bun tras la demo de cobro y factura extranjera. Cada ensayo usa BEGIN / ROLLBACK.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildLibreCargaProposal as build, initialReviewDate } from "../../../../../LibrePaq/src/lib/librecarga/propuesta.ts";
import { authorization, catalog, company, db, literal, org } from "../ventas/lab.mjs";

const read = name => readFileSync(new URL(name, import.meta.url), "utf8");
// También permite probar los candidatos sobre la versión anterior sin instalar cambios.
const oldLc = db("lc","SELECT to_regprocedure('public.lp_enrich_dates(uuid,text,text,date,jsonb)') IS NULL") === "t";
const lc = oldLc ? read("../../../../drizzle/migrations/0168_librepaq_fechas.sql") : "";
// Desde la migración 25 la RPC pública comprueba el rol y delega la revisión.
// Nunca sustituir ese control de acceso por la versión histórica durante el ensayo.
const review = db("lp", `SELECT CASE
  WHEN strpos(prosrc,'lc_customer_review(')>0 THEN 'delegated'
  WHEN strpos(prosrc,'LC_REVERSAL_DATE_MISSING')>0 THEN 'current'
  ELSE 'legacy' END FROM pg_proc WHERE oid='public.lc_review(text,uuid,text,text,jsonb,jsonb,jsonb)'::regprocedure`);
if (review === "delegated") {
  // El control de tesorería delega al mismo revisor de fechas de 20261227000017.
  assert.equal(db("lp", `SELECT strpos(r.prosrc,'LC_REVERSAL_DATE_MISSING')>0 OR (
    strpos(r.prosrc,'lc_review_before_treasury(')>0 AND EXISTS (
      SELECT FROM pg_proc b WHERE b.oid=to_regprocedure('public.lc_review_before_treasury(text,uuid,text,text,jsonb,jsonb,jsonb)')
        AND strpos(b.prosrc,'LC_REVERSAL_DATE_MISSING')>0
        AND NOT has_function_privilege('authenticated',b.oid,'EXECUTE')))
    FROM pg_proc r WHERE r.oid='public.lc_customer_review(text,uuid,text,text,jsonb,jsonb,jsonb)'::regprocedure`), "t");
}
const lp = review === "legacy"
  ? read("../../../../../LibrePaq/supabase/migrations/20261227000017_librecarga_fechas_efectivas.sql") : "";
const setup = lc + `
CREATE FUNCTION pg_temp.snapshot(o uuid,k text,s text,c date) RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT ${oldLc ? "public.lp_enrich_dates(o,k,s,c,public.lp_source(o,k,s,c))" : "public.lp_source(o,k,s,c)"}
$$;
`;
const samples = body => JSON.parse(db("lc", setup + `
CREATE TEMP TABLE samples(key text, value jsonb);
DO $$
DECLARE
 sender uuid:='${org}'; doc uuid:='83380000-0000-4000-8000-000000000827';
 category uuid:='83380000-0000-4000-8000-000000000826'; supplier uuid:=gen_random_uuid();
 reviewer uuid; bank uuid:=gen_random_uuid(); p uuid; cutoff date:='2026-11-01';
BEGIN
 SELECT user_id INTO STRICT reviewer FROM organization_members WHERE organization_id=sender AND role='admin_org';
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',reviewer,'role','authenticated')::text,true);
 ${body}
 INSERT INTO samples VALUES('today',to_jsonb(fecha_negocio_mx())),('source',to_jsonb(p));
END $$;
SELECT jsonb_object_agg(key,value) FROM samples;`));

const cartola = JSON.parse(db("lc", setup + `
 SELECT pg_temp.snapshot(organization_id,'receipt','bank:'||id,'2026-11-01')
 FROM bbva_movimientos WHERE organization_id='${org}' AND referencia='PC724-BBVA-01' AND deleted_at IS NULL`));
const proposal = { company_id:company, kind:"receipt", source:"bank:" + cartola.support,
  status:"pending", data:{...cartola,state:"active"} };
assert.equal(cartola.date, "2026-11-11");
assert.equal(initialReviewDate(proposal), "2026-11-16");
for (const day of [11, 15, 16, 30]) {
  const cut = "2026-11-" + day;
  const from = db("lc",`SELECT lp_balances('${org}','${cut}')->>'banks'`);
  const to = db("lp",`SELECT lc_balances('${company}','${cut}')->>'banks'`);
  assert.equal(Number(from), 58);
  assert.equal(Number(to), Number(from));
}
console.log("FIN-03 · depósito del 11, desvinculación el 16 y cuatro cortes por 58 MXN.");

const payment = samples(`
 INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(bank,sender,'USD Workflow','BBVA','USD',50000,'2026-11-01');
 SET LOCAL ROLE authenticated;
 PERFORM registrar_pago_proveedor_atomico(doc,'2026-11-26',100,'USD','Transferencia','WFX',bank,'',18.50);
 RESET ROLE;
 SELECT id INTO STRICT p FROM pagos_proveedor WHERE referencia='WFX' AND organization_id=sender;
 INSERT INTO samples VALUES('active',pg_temp.snapshot(sender,'payment',p::text,cutoff));
 SET LOCAL ROLE authenticated;
 PERFORM eliminar_pago_proveedor(p,'Anulación de prueba autorización');
 RESET ROLE;
 INSERT INTO samples VALUES('cancelled',pg_temp.snapshot(sender,'payment',p::text,cutoff)),
   ('deletedOn',(SELECT to_jsonb(lp_day(deleted_at)) FROM pagos_proveedor WHERE id=p)),
   ('nov',lp_balances(sender,'2026-11-30')->'cxp'),('todayBalance',lp_balances(sender,fecha_negocio_mx())->'cxp');`);
assert.equal(payment.cancelled.cancelledOn,payment.deletedOn);
assert.equal(payment.todayBalance - payment.nov,1850);
const key = "bank:" + payment.active.bankId;
const context = {
  accounts:[...catalog.accounts,{id:"qa_bank",code:"102-12-754",currency:"USD",companyId:company,
    name:"qa_bank",isAffectable:true,type:"ACTIVO",nature:"DEUDORA"}],
  mappings:[...catalog.mappings,{company_id:company,key,account_id:"qa_bank"}],
  companyId:company,locked:false,previousJournalDate:"2026-11-26",parties:[],documents:[],
};
let reviews = "";
for (const [i,data] of [payment.active,payment.cancelled].entries()) {
  const p = {kind:"payment",source:payment.source,status:"pending",data,
    company_id:company,previous_poliza_id:i ? "original" : null};
  if (i) assert.throws(() => build(p,{...context,options:{date:payment.active.date}}),/anterior/);
  const plan = build(p,{...context,options:{date:initialReviewDate(p)}});
  reviews += `
    e:=gen_random_uuid();
    ack:=lc_receive(l.token_hash,jsonb_build_object('id',e,'org',l.org_id,'kind','payment',
      'source','${payment.source}','version',${i+1},'data',${literal(data)}));
    IF ack->>'status' IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'Fallo recepción %',ack; END IF;
    ack:=lc_review(l.company_id,e,'approve',NULL,${literal(plan.poliza)},${literal(plan.movements)});
    IF ack->>'status' IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'Fallo aprobación'; END IF;
  `;
}
const debts = JSON.parse(db("lp",lp + `
 INSERT INTO accounts(id,company_id,code,name,type,nature,level,sat_group_code,currency,is_affectable)
 VALUES ('qa_bank','${company}','102-12-754','Prueba','ACTIVO','DEUDORA',3,'102.01','USD',true);
 INSERT INTO lc_mappings(company_id,key,account_id) VALUES ('${company}','${key}','qa_bank');
 DO $$ DECLARE l lc_links; e uuid; ack jsonb;
 BEGIN
   ${authorization}
   ${reviews}
 END $$;
 SELECT jsonb_build_array(lc_balances('${company}','2026-11-30')->'cxp',
    lc_balances('${company}','${payment.deletedOn}')->'cxp');`));
assert.deepEqual(debts,[payment.nov,payment.todayBalance]);
console.log("FIN-06 · Eliminación por RPC y aprobación de la reversión. CxP coincide en ambos cortes.",JSON.stringify(debts));

for (const foreign of [false,true]) {
  const seed = foreign ? `
    INSERT INTO proveedor_notas_credito(organization_id,proveedor_factura_id,folio_nc,fecha,monto,subtotal,
      tipo_cambio,tipo_cambio_mxn,moneda)
    VALUES(sender,doc,'WFNC','2026-11-25',100,100,18.5,18.5,'USD') RETURNING id INTO p;` : `
    INSERT INTO proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor)
    VALUES(supplier,sender,'Prueba NC nacional','Logistico','Naviera','Nacional');
    INSERT INTO proveedor_facturas(organization_id,proveedor_id,categoria_presupuesto_id,folio_proveedor,
      moneda,subtotal,iva,total,estado,estado_aprobacion,fecha_emision,uuid_fiscal,archivo_xml_url,rfc_proveedor)
    VALUES(sender,supplier,category,'WF-NAC-1','MXN',100,16,116,'Vigente','aprobada','2026-11-15',
      gen_random_uuid(),'test.xml','AAA010101AAA') RETURNING id INTO doc;
    INSERT INTO proveedor_notas_credito(organization_id,proveedor_factura_id,folio_nc,fecha,monto,subtotal,
      tipo_cambio,tipo_cambio_mxn,moneda,uuid_fiscal,archivo_xml_url)
    VALUES(sender,doc,'WFNC','2026-11-25',58,50,1,1,'MXN',gen_random_uuid(),'test.xml') RETURNING id INTO p;`;
  const note = samples(seed + `
    SET LOCAL ROLE authenticated;
    UPDATE proveedor_notas_credito SET estado='Aprobada',aprobada_at=now() WHERE id=p;
    UPDATE proveedor_notas_credito SET estado='Aplicada' WHERE id=p;
    RESET ROLE;
    INSERT INTO samples VALUES('active',pg_temp.snapshot(sender,'purchase_credit',p::text,cutoff)),
      ('before',lp_balances(sender,'2026-11-30')),('current',lp_balances(sender,fecha_negocio_mx()));
    SET LOCAL ROLE authenticated;
    UPDATE proveedor_notas_credito SET estado='Cancelada' WHERE id=p;
    RESET ROLE;
    INSERT INTO samples VALUES('operational',pg_temp.snapshot(sender,'purchase_credit',p::text,cutoff));
    ${foreign ? "" : "UPDATE proveedor_notas_credito SET uuid_estatus_sat='Cancelado' WHERE id=p;"}
    INSERT INTO samples VALUES('cancelled',pg_temp.snapshot(sender,'purchase_credit',p::text,cutoff)),
      ('after',lp_balances(sender,'2026-11-30')),('end',lp_balances(sender,fecha_negocio_mx()));
  `);
  assert.equal(note.active.state,"active");
  assert.equal(note.operational.cancelledOn,note.today);
  assert.equal(note.operational.fiscalCancellationConfirmed,undefined);
  assert.equal(note.cancelled.fiscalCancellationConfirmed,foreign ? undefined : true);
  assert.equal(note.cancelled.issue,undefined);
  assert.deepEqual(note.before,note.after);
  assert.equal(Math.round((note.end.cxp-note.current.cxp)*100),foreign ? 185000 : 5800);
  assert.equal(Math.round((note.end.costs-note.current.costs)*100),foreign ? 185000 : 5000);
  reviewCredit(note);
  console.log("FIN-07 · NC",foreign ? "extranjera" : "nacional","conserva noviembre y revierte en diciembre.");
}

// La prueba de la Bóveda usa un XML y metadatos de PDF sintéticos dentro de la transacción.
// Verifica ambas bajas contra una nota que ya tiene póliza, incluida la espera del SAT.
function reviewCredit(note) {
  const { _xml, ...active } = note.active;
  const foreign = active.foreign;
  const hash = "b".repeat(64);
  if (foreign) active.support = "sha256:" + hash;
  else active.xml = "<NC/>";
  const body = value => {
    const copy = {...value};
    delete copy._xml;
    return literal(copy);
  };
  const movements = [
    {accountId:"pc_cxp_ext827",cargo:foreign ? 1850 : 58,abono:0},
    {accountId:"pc_costo_ext827",cargo:0,abono:foreign ? 1850 : 50},
  ];
  if (!foreign) movements.push({accountId:"qa_iva",cargo:0,abono:8});
  const result = db("lp",lp + `
    DO $$
    DECLARE
      l lc_links; ack jsonb; ev uuid:=gen_random_uuid(); link jsonb;
      d jsonb:=${literal(active)}; row_cfdi jsonb; before_end jsonb; nov jsonb; nov_after jsonb;
      f boolean:=(d->>'foreign')::boolean; doc text; amt numeric:=(d->>'amount')::numeric;
      today date:='${note.today}';
    BEGIN
      ${authorization}
      link:=jsonb_build_object('kind','purchase_credit','source','${note.source}','org',l.org_id);
      IF f THEN
        INSERT INTO storage.objects(bucket_id,name,metadata)
          VALUES('librecarga-pdf',l.org_id||'/${hash}.pdf','{"mimetype":"application/pdf","size":1050}');
        doc:='EXT-LC-'||upper(encode(sha256(convert_to(
          '['||to_json(l.company_id)::text||',"purchase_credit",'||to_json(link->>'source')::text||',1]','UTF8')),'hex'));
      ELSE
        INSERT INTO accounts(id,company_id,code,name,type,nature,level,sat_group_code,currency,is_affectable)
        VALUES ('qa_iva',l.company_id,'119-12-754','Prueba','ACTIVO','DEUDORA',3,'119.01','MXN',true);
        doc:=upper(d->>'uuid');
      END IF;
      row_cfdi:=jsonb_build_object('uuid',doc,'third_party_id','pc_proveedor_ext827','fecha',d->>'date',
        'tipo_comprobante','E','direction','RECIBIDO','folio',d->>'reference',
        'emisor_rfc',coalesce(d->>'rfc','XEXX010101000'),'emisor_nombre','Synthetic Pacific Freight',
        'receptor_rfc',l.rfc,'receptor_nombre','Demo','concepto_principal','NC',
        'moneda',d->>'currency','tipo_cambio',d->'rate','subtotal',CASE WHEN f THEN amt ELSE 50 END,
        'iva_trasladado',CASE WHEN f THEN 0 ELSE 8 END,'total',amt,'metodo_pago','PPD','forma_pago','03',
        'uso_cfdi','G03','is_foreign_no_cfdi',f,'xml_raw',coalesce(d->>'xml',''),'uuid_relacionado',d->>'relatedUuid');
      ack:=lc_receive(l.token_hash,link||jsonb_build_object('id',ev,'data',d,'version',1));
      IF ack->>'status' IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'Alta de NC %',ack; END IF;
      ack:=lc_review(l.company_id,ev,'approve',NULL,'{"tipo":"DIARIO","fecha":"2026-11-25"}',
        ${literal(movements)},row_cfdi);
      IF ack->>'status' IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'Póliza de NC no aprobada'; END IF;
      nov:=lc_balances(l.company_id,'2026-11-30');
      before_end:=lc_balances(l.company_id,today);
      IF NOT f THEN
        ack:=lc_receive(l.token_hash,link||jsonb_build_object('id',gen_random_uuid(),
          'data',${body(note.operational)},'version',2));
        IF ack->>'status' IS DISTINCT FROM 'blocked' THEN RAISE EXCEPTION 'Se imputó la baja sin SAT %',ack; END IF;
      END IF;
      ev:=gen_random_uuid();
      ack:=lc_receive(l.token_hash,link||jsonb_build_object('id',ev,'data',${body(note.cancelled)},'version',3));
      IF ack->>'status' IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'Baja de NC %',ack; END IF;
      BEGIN
        PERFORM lc_review(l.company_id,ev,'approve',NULL,'{"tipo":"DIARIO","fecha":"2026-11-30"}','[]');
        RAISE EXCEPTION 'Se modificó noviembre';
      EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'LC_REVERSAL_DATE' THEN RAISE; END IF; END;
      ack:=lc_review(l.company_id,ev,'approve',NULL,jsonb_build_object('tipo','DIARIO','fecha',today),'[]');
      nov_after:=lc_balances(l.company_id,'2026-11-30');
      IF ack->>'status' IS DISTINCT FROM 'approved' OR nov IS DISTINCT FROM nov_after OR
          (SELECT status_sat FROM cfdi_documents WHERE company_id=l.company_id AND uuid=doc) IS DISTINCT FROM
          (CASE WHEN f THEN 'VIGENTE' ELSE 'CANCELADO' END) OR
          (lc_balances(l.company_id,today)->>'cxp')::numeric-(before_end->>'cxp')::numeric <>
          (CASE WHEN f THEN 1850 ELSE 58 END) OR
          (lc_balances(l.company_id,today)->>'costs')::numeric-(before_end->>'costs')::numeric <>
          (CASE WHEN f THEN 1850 ELSE 50 END) THEN RAISE EXCEPTION 'Baja o saldo de NC incorrecto'; END IF;
    END $$;
    SELECT 'ok';
  `);
  assert.equal(result,"ok");
}
