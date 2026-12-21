/** Own pair of disposable companies. Run after browser/history.mjs on a fresh lab.
 * Stdin is the same masked projection as local-history-audit.mjs. XML is synthetic.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { address } from "./local-fixtures.mjs";
import { jwt } from "./local-config.mjs";
import { sql } from "./local-docker.mjs";
import { reviewPair } from "./local-review-pair.mjs";

const { check, count, rpc, edge, company, org, cutoff, adminId, rfc } = await reviewPair("hist_");
const journal = () =>
  sql(
    "lp",
    "SELECT count(*),sum(m.cargo),sum(m.abono),md5(string_agg(row_to_json(p)::text||row_to_json(m)::text,'' ORDER BY p.id,m.id)) FROM polizas p JOIN poliza_movements m ON p.id=m.poliza_id WHERE p.company_id='" +
      company +
      "'",
  );
const source = JSON.parse(readFileSync(0, "utf8"));
const archive = new Map(source.docs.map((d) => [d.u, d]));
const sample = Array.from({ length: 12 }, (_, i) => {
  const month = "2026-" + String(i + 1).padStart(2, "0");
  const item = source.items.find(
    (x) =>
      x.kind === "sale" &&
      x.d.slice(0, 7) === month &&
      (x.candidate || x.expected) &&
      archive.get(x.candidate || x.u)?.p,
  );
  assert.ok(item, "Missing sale " + month);
  const d = archive.get(item.candidate || item.u);
  assert.equal(d.ref, item.ref);
  assert.equal(d.d, item.d);
  assert.equal(d.cur, item.cur);
  assert.equal(Number(d.a), Number(item.a));
  assert.match(item.id, /^[0-9a-f-]{36}$/);
  assert.match(d.u, /^[0-9a-f-]{36}$/);
  assert.match(item.ref, /^[0-9A-F]{18}$/);
  assert.match(d.method, /^P(PD|UE)$/);
  assert.match(d.d, /^2026-\d{2}-\d{2}$/);
  assert.match(d.cur, /^(MXN|USD)$/);
  const amount = Number(d.a),
    rate = Number(d.rate);
  assert.ok(amount > 0 && Number.isFinite(amount) && rate > 0 && Number.isFinite(rate));
  const xml =
    '<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" Version="4.0" Fecha="' +
    d.d +
    'T12:00:00" Folio="' +
    d.ref +
    '" SubTotal="' +
    amount +
    '" Total="' +
    amount +
    '" Moneda="' +
    d.cur +
    '" TipoCambio="' +
    rate +
    '" MetodoPago="' +
    d.method +
    '" TipoDeComprobante="I">' +
    '<cfdi:Emisor Rfc="' +
    rfc +
    '" Nombre="Empresa de prueba"/><cfdi:Receptor Rfc="BBB010101BBB" Nombre="Cliente de prueba"/>' +
    '<cfdi:Conceptos><cfdi:Concepto ClaveProdServ="01010101" Cantidad="1" ValorUnitario="' +
    amount +
    '" Descripcion="Test" Importe="' +
    amount +
    '"/></cfdi:Conceptos>' +
    '<cfdi:Complemento><tfd:TimbreFiscalDigital UUID="' +
    d.u +
    '"/></cfdi:Complemento></cfdi:Comprobante>';
  return {
    id: randomUUID(),
    month: month + "-01",
    fiscal: d.u,
    ref: d.ref,
    date: d.d,
    amount,
    rate,
    cur: d.cur,
    method: d.method,
    known: !!item.u,
    xml,
    path: org + "/emitidas/" + d.u + ".xml",
  };
});
await check("connect", { code: await rpc("lc_issue_code"), cutoff: "2026-12-01" });
await check("revoke");
assert.deepEqual(await check("sale",{id:sample[0].id}),{linked:false,events:[]});
assert.equal((await check("status")).link.state, "revoked");
assert.equal(sql("lc", "SELECT count(*) FROM lp_financial_sources WHERE organization_id='" + org + "'"), "0");
for (const row of sample.filter((x) => x.known)) {
  const put = await fetch(address("lc") + "/storage/v1/object/facturas/" + row.path, {
    method: "POST",
    body: row.xml,
    headers: {
      Authorization: "Bearer " + jwt("service_role"),
      apikey: jwt("anon"),
      "content-type": "application/xml",
    },
  });
  assert.equal(put.status, 200);
}
const dataset =
  "CREATE TEMP TABLE sample AS SELECT * FROM jsonb_to_recordset(convert_from(decode('" +
  Buffer.from(JSON.stringify(sample)).toString("base64") +
  "','base64'),'UTF8')::jsonb) AS x(id uuid,month date,fiscal text,ref text,date date,amount numeric,rate numeric,cur text,method text,known boolean,xml text,path text);";
const customer = randomUUID(),
  ship = randomUUID();
sql(
  "lc",
  `BEGIN;SET LOCAL ROLE postgres;
  ${dataset}
  -- Simulated daily rate at the document rate. No call to DOF.
  CREATE TEMP TABLE inserted_rates AS WITH inserted AS (
    INSERT INTO tipos_cambio_dof(fecha,usd_mxn,fuente,origen,fecha_publicacion_usd)
      SELECT date,rate,'Prueba local','manual',date FROM sample WHERE cur='USD'
      ON CONFLICT DO NOTHING RETURNING fecha
  ) SELECT fecha FROM inserted;
  INSERT INTO clientes(id,organization_id,nombre,email) VALUES('${customer}','${org}','Histórico','test@example.test');
  INSERT INTO embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado)
    VALUES('${ship}','${org}','${customer}','ELIMP97413','Marítimo','Importación','Confirmado');
  INSERT INTO facturas(id,organization_id,cliente_id,cliente_nombre,rfc_cliente,numero,embarque_id,fecha_emision,
    fecha_vencimiento,moneda,tipo_cambio,subtotal,iva,total,estado,metodo_pago)
    SELECT id,'${org}','${customer}','Histórico','BBB010101BBB',ref,'${ship}',date,date+30,cur::moneda,rate,
      amount,0,amount,'Borrador',method FROM sample;
  INSERT INTO conceptos_factura(factura_id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda,tipo_iva,tasa_iva_aplicada)
    SELECT id,'${org}','${ship}','Prueba',1,amount,amount,cur::moneda,'tasa_0',0 FROM sample;
  UPDATE facturas f SET estado='Emitida',uuid_fiscal=CASE WHEN s.known THEN s.fiscal END,
    factura_xml_backup_path=CASE WHEN s.known THEN s.path END FROM sample s WHERE f.id=s.id;
  DO $test$ BEGIN
    IF EXISTS (SELECT FROM facturas f JOIN sample s ON s.id=f.id WHERE s.amount<>f.total OR s.rate<>f.tipo_cambio)
    THEN RAISE EXCEPTION 'Native document totals differ from sample'; END IF;
  END $test$;
  -- Keep these fabricated rates transaction-local even when this lab is reused.
  DELETE FROM tipos_cambio_dof d USING inserted_rates r WHERE r.fecha=d.fecha AND d.fuente='Prueba local';
COMMIT;`,
);
// Simplified balanced test postings. Actual journal integrity is checked separately in history-vault.sql.
sql(
  "lp",
  `BEGIN;
  ${dataset}
  INSERT INTO accounts(id,company_id,code,name,type,nature,level,is_affectable,sat_group_code,initial_balance)
    VALUES ('${company}1','${company}','105.01','Test','ACTIVO','DEUDORA',1,true,'105.01',0),
           ('${company}2','${company}','401.01','Test','INGRESOS','ACREEDORA',1,true,'401.01',0);
  INSERT INTO polizas(id,company_id,tipo,folio,fecha,ejercicio,periodo,concepto,cfdi_uuid,origin,review_status)
    SELECT '${company}'||fiscal,'${company}','DIARIO',extract(month from date),date,2026,extract(month from date),
      'Replay',fiscal,'ADD_AUTO','APROBADA' FROM sample;
  INSERT INTO poliza_movements(id,poliza_id,account_id,account_code,account_name,cargo,abono,cfdi_uuid)
    SELECT gen_random_uuid()::text,'${company}'||fiscal,'${company}'||i,CASE i WHEN 1 THEN '105.01' ELSE '401.01' END,'Test',
      CASE WHEN i=1 THEN round(amount*rate,2) ELSE 0 END,CASE WHEN i=2 THEN round(amount*rate,2) ELSE 0 END,fiscal
    FROM sample CROSS JOIN generate_series(1,2) i;
  INSERT INTO cfdi_documents(id,company_id,uuid,fecha,tipo_comprobante,direction,emisor_rfc,emisor_nombre,
    receptor_rfc,receptor_nombre,concepto_principal,moneda,tipo_cambio,total,xml_raw,status_sat,metodo_pago,poliza_id,folio)
    SELECT '${company}'||fiscal,'${company}',fiscal,date,'I','EMITIDO','${rfc}','A','BBB010101BBB','B','Replay',cur,rate,amount,
      xml,'VIGENTE',method,'${company}'||fiscal,ref FROM sample;
COMMIT;`,
);
const baseline = journal();
await check("connect", { code: await rpc("lc_issue_code"), cutoff });
assert.equal((await check("status")).link.state, "paused");
let historyMonth = null,
  received = 0;
for (const row of sample) {
  const { month } = row;
  const preview = await check("history-preview", { month });
  assert.equal(preview.total, 1, month + " unexpected source count");
  assert.equal(count(), received);
  const prepared = await check("seed-month", { month, historyMonth, cutoff });
  assert.deepEqual(prepared, preview);
  historyMonth = month;
  const repeated = await check("seed-month", { month, historyMonth, cutoff });
  assert.equal(repeated.newEvents, 0);
  assert.equal((await edge("resume")).status, 409);
  const status = await check("status", { batchOnly: true });
  assert.equal(status.total, 1);
  await check("resume", { historyMonth, cutoff });
  await check("sync");
  await check("pause");
  assert.equal(count(), ++received, "Month escaped or skipped: " + month);
  const detail = await check("sale", {id:row.id});
  assert.equal(detail.linked,true);
  assert.equal(detail.events.length,1);
  const invoice = detail.events[0];
  assert.equal(invoice.source,row.id);
  assert.equal(invoice.kind,"sale");
  assert.equal(invoice.currency,row.cur);
  assert.equal(Number(invoice.amount),row.amount);
  assert.ok(invoice.id && invoice.version && invoice.status);
  assert.ok(!Object.keys(invoice).some(k=>k.startsWith("_") || k==="xml" || k==="pdf"));
  assert.equal(await check("detail",{id:invoice.id}).then(d=>d.status), invoice.status);
  assert.equal(count(),received,"Reading an invoice must not enqueue or approve proposals");
  const report = await rpc("lc_history_report", { p_year: 2026, p_month: received });
  assert.equal(report.total, row.known ? 1 : 2);
  assert.equal(
    report.counts[row.known ? "linked" : "candidate"],
    1,
    month + " " + JSON.stringify(report.counts),
  );
  assert.equal(journal(), baseline);
  console.log(month.slice(0, 7), row.known ? "linked" : "candidate");
}
await check("seed", { historyMonth, cutoff });
assert.equal((await check("status")).link.history_month, null);
assert.equal(count(), sample.length);
assert.equal(sql("lc", "SELECT count(*) FROM lp_outbox WHERE org='" + org + "'"), String(sample.length));
assert.equal(
  sql(
    "lc",
    "SELECT count(*) FROM lp_history WHERE org='" +
      org +
      "' AND actor='" +
      adminId +
      "' AND action='history_month'",
  ),
  String(sample.length * 2),
);
assert.equal(
  sql(
    "lp",
    "SELECT count(*) FROM lc_proposals p WHERE company_id='" +
      company +
      "' AND p.status IS DISTINCT FROM (SELECT status FROM lc_changes WHERE event_id=p.id AND company_id=p.company_id ORDER BY seq DESC LIMIT 1)",
  ),
  "0",
);
assert.equal(journal(), baseline);
console.log("12 monthly deliveries, original test journals unchanged, link paused");
