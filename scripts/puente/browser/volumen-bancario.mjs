// Sólo para el entorno efímero del puente. Los PDF, titulares, cuentas y pagos son sintéticos.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { informeOriginal } from "../../../supabase/functions/parse-bank-statement/sellarLectura.ts";
import { assertLocalDocker, containerName, docker, net, sql } from "../local-docker.mjs";
import { propuestas } from "../../../src/features/tesoreria/domain/evidencia.ts";

const tag = "muestra55";
const user = "11110000-1000-4000-8000-000000000001";
const claims = "SET LOCAL request.jwt.claims = '" + JSON.stringify({ sub: user, role: "authenticated" }) + "';";
const hash = (buf) => createHash("sha256").update(buf).digest("hex");
const json = (x) => "'" + JSON.stringify(x).replaceAll("'", "''") + "'::jsonb";
const day = (month, d) => new Date(Date.UTC(2026, month - 1, d)).toISOString().slice(0, 10);
const token = hash("laboratorio-2027");
const batch = (k, queries) => sql(k, "BEGIN;" + queries.join(";\n") + ";COMMIT;").split("\n").filter(Boolean);
const toMoney = (v) => Number((v / 100).toFixed(2));

function plan() {
  return [
    ["BBVA","MXN",6,6,[45,40,43,40,44,48,52,28,50,48,37]],
    ["BBVA","USD",6,8,[107,80,69,76,75,86,91,66,84,86,111]],
    ["BASE","MXN",6,0,[9,4,3,0,0,4,3,5,3,0,0]],
    ["BASE","USD",6,0,[10,21,26,29,31,0,0,0,0,0,0]],
    ["BBVA","MXN",19,2,[0,0,0,0,0,2,0,3,2,0,0]],
  ].map(([bank,currency,start,prior,counts],index) => ({
    index, start, prior, counts, last4: String(7001+index), bankId: randomUUID(), bank, currency, target: tag + index,
  }));
}

function readings(account) {
  let balance = 1000000 + account.index;
  const items = account.counts.map((count, i) => {
    const month = i + 1;
    const pages = 7 + (account.index*11+i < 24 ? 1 : 0);
    const opening = balance;
    const lines = Array.from({length:count}, (_,j) => {
      const d = month === 8 ? (j < account.prior ? 1 : account.start) : 1 + j % 26;
      const cents = (j % 3 ? 1 : -1) * (101 + j + month + account.index);
      balance += cents;
      return { id: randomUUID(), date: day(month,d), page: 1+Math.floor(j*pages/count),
        reference: "TEST-"+month+"-"+j, description: "Prueba "+j, amount: toMoney(cents) };
    });
    const credits = lines.filter(l => l.amount > 0);
    const sum = (arr) => arr.reduce((s,l)=>s + Math.round(l.amount*100),0);
    return { accountLast4: account.last4, bank: account.bank, currency: account.currency, from: day(month,1),
      to: day(month+1,0), lines, opening: toMoney(opening), closing: toMoney(balance), pages,
      credits: toMoney(sum(credits)), debits: toMoney(sum(credits)-sum(lines)), creditCount: credits.length,
      debitCount: count - credits.length, readPages: Array.from({length:pages},(_,i)=>i+1), status: "review" };
  });
  // Dos saldos de control y todos los importes generados en centavos, sin copiar datos de cliente.
  if (account.index === 0) {
    const shift = 1736527 - Math.round(items[9].opening*100);
    for (const item of items) {
      item.opening = toMoney(Math.round(item.opening*100)+shift);
      item.closing = toMoney(Math.round(item.closing*100)+shift);
    }
    const oct = items[9];
    const adj = 4254067 - Math.round(oct.closing*100);
    oct.lines[1].amount = toMoney(Math.round(oct.lines[1].amount*100)+adj);
    oct.credits = toMoney(Math.round(oct.credits*100)+adj);
    items[10].opening = oct.closing = 42540.67;
    items[10].closing = toMoney(Math.round(items[10].closing*100)+adj);
  }
  return items;
}

async function pdf(item) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Courier);
  for (const number of item.readPages) {
    const page = doc.addPage();
    const body = ["LABORATORIO - SIN VALIDEZ - "+item.bank+" "+item.accountLast4+" "+item.currency,
      item.from+" / "+item.to+"    "+number+" / "+item.pages,
      "Inicio "+item.opening.toFixed(2)+" Fin "+item.closing.toFixed(2),
      "Referencia   Fecha  Cantidad  Concepto",
      ...item.lines.filter(l=>l.page===number).map(l=>[l.reference,l.date,l.amount.toFixed(2),l.description].join(" "))];
    page.drawText(body.join("\n"), {font,size:10,x:32,y:790,lineHeight:16});
  }
  const bytes = Buffer.from(await doc.save());
  // Cotejar texto real extraíble. La respuesta de IA se sustituye por el patrón, sin red externa.
  const text = execFileSync("pdftotext",["-layout","-","-"],{input:bytes,encoding:"utf8"});
  assert.equal(text.split("\f").length-1,item.pages);
  assert.deepEqual(text.split(/\r?\n/).filter(row=>row.startsWith("TEST-")).map(s=>s.trim().split(/\s+/).slice(0,3)),
    item.lines.map(l=>[l.reference,l.date,l.amount.toFixed(2)]));
  return bytes;
}

function guard() {
  assertLocalDocker();
  const ns = process.env.PUENTE_DIRECT_REPLAY_ID;
  assert.match(ns ?? "", /^replay-[a-f0-9]{32}$/);
  assert.equal(docker(["network","inspect",net,"--format","{{.Internal}}"]).stdout.trim(),"true");
  for (const k of ["lc","lp"]) {
    assert.equal(docker(["inspect",containerName(k,"db"),"--format",
      '{{index .Config.Labels "dev.librecarga.puente-contable"}}']).stdout.trim(),ns);
    assert.equal(sql(k,"SHOW cron.launch_active_jobs"),"off");
  }
}

function seed(org, accounts) {
  batch("lc",accounts.map(a=> {
    const aug = a.items[7];
    const opening = Math.round(aug.opening*100)+aug.lines.slice(0,a.prior).reduce((s,x)=>s+Math.round(x.amount*100),0);
    return "INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,numero_cuenta,moneda,saldo_inicial,fecha_saldo_inicial) VALUES('" +
      a.bankId+"','"+org+"','"+a.target+"','"+a.bank+"','0000"+a.last4+"','"+a.currency+"',"+toMoney(opening)+",'"+day(8,a.start)+"')";
  }));
  const rows = accounts.map(({bankId,bank,last4,currency})=>({bankId,bank,last4,currency}));
  batch("lp",[claims,"SELECT erp27_publish_banks('"+token+"','"+org+"',"+json(rows)+")",...accounts.map(a=>
    "INSERT INTO accounts(id,company_id,code,name,type,nature,level,is_affectable,sat_group_code,currency) VALUES('"+
    a.target+"','demo','102.8"+a.index+"','Banco simulado "+a.index+"','ACTIVO','DEUDORA',1,true,'102.01','"+a.currency+
    "'); INSERT INTO lc_mappings(company_id,key,account_id) VALUES('demo','bank:"+a.bankId+"','"+a.target+"')")]);
}
function sendVersion(docs, version) {
  const jobs = batch("lc",docs.map(d=>"SELECT lp_bank_next('"+d.id+"')")).map(s=>JSON.parse(s));
  assert.equal(jobs.length,docs.length);
  const responses = batch("lp",jobs.flatMap(({statement:s,file},i)=>{
    const {id,bytes,item} = docs[i];
    assert.equal(s.version,version);
    assert.equal(s.id,id);
    assert.equal(s.support,"sha256:"+hash(bytes));
    if (version===3) assert.deepEqual(s.lines,item.lines);
    if (version===2) assert.deepEqual(s.lines,[]);
    const call = "SELECT erp27_receive_bank('"+token+"',"+json(s);
    const loads = [];
    if (version===1) {
      assert.deepEqual(Buffer.from(file,"base64"),bytes);
      const path = s.org+"/"+id+"/"+hash(bytes)+".pdf";
      loads.push("INSERT INTO storage.objects(bucket_id,name,metadata) SELECT 'librecarga-bank','"+path+"',"+
        json({mimetype:"application/pdf",size:bytes.length})+" WHERE ("+call+",true)->>'objectName')='"+path+"'");
    }
    return [...loads,call+",false)",call+",false)"];
  })).map(s=>JSON.parse(s));
  assert.equal(responses.length,docs.length*2);
  const confirmed = batch("lc",jobs.map(({statement:s,lease},i)=>{
    const a = responses[i*2];
    assert.deepEqual(a,responses[i*2+1]);
    assert.equal(a.id,s.id); assert.equal(a.version,version); assert.equal(a.support,s.support);
    return "SELECT lp_bank_ack('"+s.id+"','"+lease+"',"+version+",'"+a.receivedAt+"',null)";
  }));
  assert.deepEqual(confirmed,docs.map(()=>"t"));
}
function checkProjection(docs) {
  const actual = sql("lp", `SELECT jsonb_build_array(o.source_id,o.statement_id,b.account_id,
      (b.fecha AT TIME ZONE 'UTC')::date,b.referencia,b.descripcion,b.cargo_banco,b.abono_banco,
      b.ejercicio,b.periodo,o.detail->'page',b.matched_movement_id)
    FROM bank_statement_lines b JOIN erp27_bank_origin o ON o.line_id=b.id AND o.company_id=b.company_id
    WHERE b.company_id='demo' AND b.account_id LIKE 'muestra55%' ORDER BY o.source_id`);
  const expected = docs.flatMap(({id,a,item})=>item.lines.map(l=>[
    l.id,id,a.target,l.date,l.reference,l.description,Math.max(0,-l.amount),Math.max(0,l.amount),
    2026,Number(l.date.slice(5,7)),l.page,null,
  ])).sort((a,b)=>a[0]<b[0]?-1:1);
  assert.equal(new Set(expected.map(l=>l[0])).size,1561);
  assert.deepEqual(actual.split("\n").map(row=>JSON.parse(row)),expected);
}
function checkCandidates(item) {
  const filas = item.lines.map(l=>({fecha:l.date,importe:l.amount,referencia:l.reference,vinculos:[],revision:null}));
  const movimientos = filas.slice(0,24).map((l,i)=>({...l,aplicado:0,importe:i<17?l.importe:l.importe+50000}));
  const result = propuestas({filas,movimientos,corte:"2026-08-06",cierre:null});
  assert.equal(result.filter(x=>x.exacto).length,17);
  assert.deepEqual([item.opening,item.closing,filas.length,movimientos.length],[17365.27,42540.67,48,24]);
}
export async function checkVolume() {
  guard();
  const org=sql("lc","SELECT org FROM lp_connections WHERE state='paused' AND company='demo'");
  assert.match(org,/^[a-f0-9-]{36}$/);
  const accounts=plan().map(a=>({...a,items:readings(a)}));
  seed(org,accounts);
  const ids = accounts.map(a=>"'"+a.bankId+"'").join(",");
  const snapshot=()=>[
    sql("lc","SELECT jsonb_agg(to_jsonb(q) ORDER BY id) FROM lp_outbox q"),
    sql("lc","SELECT count(*) FROM bbva_movimientos"),
    sql("lp","SELECT count(*) FROM polizas WHERE company_id='demo'"),
    sql("lp","SELECT count(*) FROM lc_proposals WHERE company_id='demo'"),
  ];
  const before=snapshot();
  const docs=[];
  for(let month=0;month<11;month++) for (const a of accounts) {
    const item=a.items[month];
    if (month) assert.equal(a.items[month-1].closing,item.opening);
    docs.push({a,item,bytes:await pdf(item)});
  }
  assert.equal(new Set(docs.map(d=>hash(d.bytes))).size,55);
  assert.equal(docs.reduce((n,d)=>n+d.item.pages,0),409);
  assert.equal(docs.filter(d=>!d.item.lines.length).length,18);
  assert.equal(docs.reduce((n,d)=>n+d.item.lines.length,0),1561);
  const checks=batch("lp",docs.map(({a,item})=>"SELECT erp27_bank_preflight('"+token+"','"+org+"','"+
    a.bankId+"','"+a.bank+"','"+a.last4+"','"+a.currency+"','"+item.from+"','"+item.to+"')->>'ready'"));
  assert.deepEqual(checks,docs.map(()=>"true"));
  for(let v=1;v<=3;v++) {
    if(v===2) {
      const sellos=[];
      for(const {a,item,id,bytes} of docs) {
        const informe=await informeOriginal(Uint8Array.from(bytes).buffer,item);
        sellos.push("SELECT public.banco_pdf_sellar('"+a.bankId+"','"+id+"','"+user+"','"+org+
          "','sha256:"+hash(bytes)+"',"+json(item)+","+json(informe)+",false)->>'modelReport'");
      }
      assert.deepEqual(batch("lc",sellos),docs.map(()=>"model_unreported"));
    }
    const result=batch("lc",[claims,"SET LOCAL ROLE authenticated",...docs.map(({a,item,id,bytes})=>{
      const data=v===1?{desde:item.from,hasta:item.to,base64:bytes.toString("base64")}:
        {id,version:v-1,lectura:{...item,status:v===2?"review":"verified"},origen:v===2?"ia":"manual"};
      if(v===3) return "WITH propuesta AS (SELECT "+json(data)+" datos), consulta AS MATERIALIZED ("+
        "SELECT datos,banco_estado_pdf('"+a.bankId+"','cotejar',datos) resumen FROM propuesta) "+
        "SELECT banco_estado_pdf('"+a.bankId+"','lectura',datos||jsonb_build_object('decision',"+
        "jsonb_build_object('confirmo',true,'firma',resumen->>'firma')||CASE WHEN resumen->>'resultado'='coincidencia' "+
        "THEN '{}'::jsonb ELSE '{\"acepto\":true,\"motivo\":\"Simulación de revisión del original de laboratorio\"}'::jsonb END))->>'id' FROM consulta";
      return "SELECT banco_estado_pdf('"+a.bankId+"','"+(v===1?"recibir":"lectura")+"',"+json(data)+")->>'id'";
    })]);
    assert.equal(result.length,docs.length);
    result.forEach((id,i)=>{ if(v===1) docs[i].id=id; else assert.equal(id,docs[i].id); });
    sendVersion(docs,v);
    assert.equal(sql("lp","SELECT count(*) FROM bank_statement_lines WHERE account_id LIKE 'muestra55%'"),v===3?"1561":"0");
    assert.deepEqual(snapshot(),before);
  }
  assert.equal(sql("lc","SELECT count(*) FROM banco_estados WHERE cuenta_id IN ("+ids+") AND entregada=3 AND version=3"),"55");
  assert.equal(sql("lp","SELECT count(*) FROM erp27_bank_evidence WHERE account_id LIKE 'muestra55%'"),"165");
  assert.equal(sql("lc","SELECT count(*) FILTER(WHERE b.fecha<c.fecha_saldo_inicial)||'/'||count(*) FILTER(WHERE b.fecha>=c.fecha_saldo_inicial) FROM banco_evidencias b JOIN cuentas_bancarias c ON b.cuenta_id=c.id WHERE c.id IN ("+ids+")"),"1054/507");
  assert.equal(sql("lc","SELECT state FROM lp_connections WHERE org='"+org+"'"),"paused");
  checkProjection(docs);
  checkCandidates(accounts[0].items[9]);
  console.log("55 PDF sintéticos, 409 páginas, 50 continuidades, 18 vacíos, 1,561 líneas cotejadas en destino (1,054/507), 165 acuses repetidos. 17/24 propuestas. Cola y libros sin cambios.");
}
