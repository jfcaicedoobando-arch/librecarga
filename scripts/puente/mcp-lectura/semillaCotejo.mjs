import { strict as assert } from "node:assert";
import { createHash, randomBytes } from "node:crypto";
import { call, fixture } from "../local-fixtures.mjs";
import { iniciarMcp } from "./servidor.mjs";
import { banco, bancos, foto, linea, org, uid } from "./semilla01.mjs";

const {company} = fixture;
const digest = s=>createHash("sha256").update(s).digest("hex");
const pdf = n=>digest("PDF sintético "+n);
export const borrador = uid(1961);
export const evento = i=>uid(1700+i);
const dia = "2026-12-05";
function estado(ctx,n,ct) {
  const cantidad=n===1800?2:1;
  return banco(ctx,n,"2026-12",cantidad,1,ct,"verified",500).replaceAll("'"+uid(n)+"','solo-laboratorio'","'"+pdf(n)+"','solo-laboratorio'")
    +`UPDATE public.banco_estados SET digest='${pdf(n)}' WHERE id='${uid(n)}';
      UPDATE public.banco_evidencias SET origen='${pdf(n)}' WHERE origen='${uid(n)}';`;
}

function receptor(n,ct) {
  const id = uid(n), archivo = org+"/"+id+"/"+pdf(n)+".pdf", cuenta = n===1800?"'banco-qa'":"NULL";
  const lines = [1,2].slice(0,n===1800?2:1).map(i=>({id:linea(n,i),date:dia,amount:500}));
  const data = {org,version:1,bankId:ct,currency:"MXN",from:"2026-12-01",to:"2026-12-31",
    support:"sha256:"+pdf(n),status:"verified",lines,opening:0,closing:lines.length*500};
  const receipt = {id,version:1,support:data.support,status:"verified"};
  return `INSERT INTO storage.objects(bucket_id,name,metadata)
    VALUES('librecarga-bank','${archivo}','{"mimetype":"application/pdf","size":1000}');
    INSERT INTO public.erp27_bank_evidence(company_id,account_id,statement_id,version,starts,ends,object_name,payload,receipt,document_only)
    VALUES('${company}',${cuenta},'${id}',1,'2026-12-01','2026-12-31','${archivo}',
    '${JSON.stringify(data)}','${JSON.stringify(receipt)}',${n!==1800});`;
}

async function origen(ctx,clave) {
  const actor = ctx.admin.sesion.user.id;
  await foto(ctx,`UPDATE public.lp_connections SET credential='${clave}' WHERE org='${org}';
    INSERT INTO public.tipos_cambio_dof(fecha,usd_mxn) VALUES('2026-04-15',18);
    INSERT INTO public.lp_outbox(id,org,kind,source,version,payload) OVERRIDING SYSTEM VALUE
    SELECT ('91681000-0000-4000-8000-'||lpad((1700+i)::text,12,'0'))::uuid,'${org}','sale','${uid(907)}',
      CASE WHEN i=3 THEN 2 ELSE i+100 END,'{"date":"2026-02-03","rate":1}'::jsonb FROM generate_series(1,51) i;
    UPDATE public.pagos_factura SET rep_cancelado_uuid='${uid(1900)}',facturapi_rep_id='rep-lab',
      timbrado_rep_en=now(),rep_xml_backup_path='${org}/rep/${uid(912)}.xml' WHERE id='${uid(911)}';
    INSERT INTO public.sustituciones_rep(organization_id,pago_id,version_pago,original,proveedor_original,respaldo_original,
      revision,actor,fase,sustituto,proveedor_nuevo,respaldo_nuevo,folio,timbrado,cancela,solicitado,acuse,cerrado,fiscal)
    VALUES('${org}','${uid(911)}',now(),'${uid(1900)}','rep-previo','archivo','lab','${actor}','finalizada',
      '${uid(912)}','rep-lab','${org}/rep/${uid(912)}.xml',1,now(),'${actor}',now(),'${org}/rep/${uid(1900)}-acuse.xml',now(),
      '{"version":2,"calculo":{"fecha":"2026-11-25","conciliado":true,"tipoCambio":19,"totalMxn":4750}}');
    INSERT INTO public.lp_outbox(id,org,kind,source,payload)
      VALUES('${evento(60)}','${org}','receipt','${uid(911)}','{"date":"2026-11-25"}');
   `+estado(ctx,1800,bancos[0])+estado(ctx,1801,bancos[1]));
}

async function destino(ctx,clave) {
  const db = ctx.verificar.db.lp, actor = ctx.propietario.user.id;
  await db.begin(async t=>{
    const [r] = await t`SELECT EXISTS(SELECT FROM puente_test.migrations) AS local,
      (SELECT bool_and(source_paused) FROM public.lc_links) AS pausa`;
    assert(r.local && r.pausa);
    await t`SET LOCAL session_replication_role = replica`;
    await t`UPDATE public.lc_links SET token_hash=${digest(clave)} WHERE company_id=${company}`;
    await t.unsafe(`INSERT INTO public.lc_proposals(id,company_id,kind,source,version,digest,data,status)
      SELECT ('91681000-0000-4000-8000-'||lpad((1700+i)::text,12,'0'))::uuid,'${company}','sale','${uid(907)}',
        CASE WHEN i=3 THEN 1 ELSE i+100 END,repeat('d',64),'{"date":"2026-02-03","rate":1}'::jsonb,'pending'
        FROM generate_series(2,51) i;
      INSERT INTO public.accounts(id,company_id,code,name,type,nature,level,is_affectable,sat_group_code,currency,initial_balance)
      VALUES ('banco-qa','${company}','102.01.777','Banco','ACTIVO','DEUDORA',3,true,'102.01','MXN',57000),
        ('cxc-qa','${company}','105.01.777','Cartera','ACTIVO','DEUDORA',3,true,'105.01','MXN',0),
        ('cxp-qa','${company}','201.01.777','Pasivos','PASIVO','ACREEDORA',3,true,'201.01','MXN',0),
        ('ing-qa','${company}','401.01.777','Ingresos','INGRESOS','ACREEDORA',3,true,'401.01','MXN',0);
      INSERT INTO public.lc_mappings(company_id,key,account_id) VALUES('${company}','bank:${bancos[0]}','banco-qa');
      INSERT INTO public.erp27_bank_catalogs(company_id,org_id,accounts) VALUES('${company}','${org}',
        '${JSON.stringify(bancos.slice(0,2).map(bankId=>({bankId,bank:"Banco QA",last4:"0101",currency:"MXN"})))}');
      ${receptor(1800,bancos[0])}
      ${receptor(1801,bancos[1])}
      INSERT INTO public.bank_statement_lines(id,company_id,account_id,fecha,ejercicio,periodo,descripcion,cargo_banco,abono_banco)
      VALUES('renglon-qa','${company}','banco-qa','${dia}',2026,12,'Laboratorio',0,500);
      INSERT INTO public.erp27_bank_origin(line_id,company_id,statement_id,source_id,detail)
      SELECT 'renglon-qa','${company}',statement_id,'${linea(1800,2)}',payload#>'{lines,1}'
        FROM public.erp27_bank_evidence WHERE statement_id='${uid(1800)}';
      INSERT INTO public.polizas(id,company_id,tipo,folio,fecha,ejercicio,periodo,concepto,review_status)
        VALUES('pol-qa','${company}','INGRESO',100,'${dia}',2026,12,'Ingreso de laboratorio','APROBADA');
      INSERT INTO public.poliza_movements(id,poliza_id,account_id,account_code,account_name,cargo,abono)
        VALUES('mov-qa','pol-qa','banco-qa','102.01.777','Banco',300,0),('mov-qa-2','pol-qa','cxc-qa','105.01.777','Cartera',0,300);
      INSERT INTO public.bank_statement_matches(id,company_id,bank_line_id,movement_id,poliza_id,matched_amount,match_type)
        VALUES('apli-qa','${company}','renglon-qa','mov-qa','pol-qa',300,'MANUAL');
      INSERT INTO public.rebuild_access VALUES('${company}',2026,'${actor}','read');
      INSERT INTO public.rebuild_runs(id,company_id,fiscal_year,captured_by,source_digest,source_catalog)
        VALUES('${uid(1960)}','${company}',2026,'${actor}',repeat('f',64),'{"accounts":[]}');
      INSERT INTO public.rebuild_books(id,run_id,kind) VALUES('${borrador}','${uid(1960)}','draft');
      INSERT INTO public.rebuild_accounts(book_id,code,name,currency,nature,sat_group,postable,is_bank,bank_id,bank_source,valid_from)
        VALUES('${borrador}','102.01.777','Banco en revisión','MXN','DEUDORA','102.01',true,true,'${bancos[0]}','{}','2026-01-01');`);
    await t`SET LOCAL session_replication_role = origin`;
  });
  const [r] = await db`SHOW session_replication_role`;
  assert.equal(r.session_replication_role,"origin");
}

export async function prepararCotejo(ctx,c) {
  const clave = randomBytes(32).toString("hex");
  await origen(ctx,clave);
  await destino(ctx,clave);
  const r = await delegar(ctx,[c]);
  return {...r,cliente:r.clientes[0]};
}

export async function delegar(ctx,conexiones) {
  async function acceso(p_action,p_id=null) {
    const r = await call("lp","/rest/v1/rpc/erp27_mcp_connections",{method:"POST",token:ctx.propietario.access_token,
      body:{p_company:company,p_action,p_id,p_scope:"read",p_name:"Cotejo de laboratorio"}});
    assert.equal(r.status,200,r.data?.message);
    return r.data;
  }
  const lecturas = [], ids = [];
  const revocar = async()=>{
    for(const id of ids) assert((await acceso("revoke",id)).revoked);
  };
  ctx.terminar.push(revocar);
  for(const c of conexiones) {
    const {id,secret:token} = await acceso("issue");
    assert.match(token,/^lp_mcp_[a-f0-9]{64}$/);
    ids.push(id);
    lecturas.push({acceso:c.id,org,company,token});
  }
  const corte = await iniciarMcp("corte",ctx.informe.red,ctx.terminar);
  const previo = ctx.lc;
  ctx.lc = await iniciarMcp("lc",ctx.informe.red,ctx.terminar,{corte,lp:ctx.lp,lecturas});
  const clientes = conexiones.map(c=>c.conVersion(c.version));
  for(const c of clientes) await c.iniciar();
  return {clientes,revocar, restaurar:()=>{ctx.lc=previo;}};
}
