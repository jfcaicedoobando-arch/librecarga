import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { address, call } from "./local-fixtures.mjs";
import { sql } from "./local-docker.mjs";
import { jwt } from "./local-config.mjs";
import { reviewPair } from "./local-review-pair.mjs";

export const months = Array.from({ length: 12 }, (_, index) => {
  const n = index + 1;
  const mm = String(n).padStart(2, "0");
  return {
    n, month: `2026-${mm}-01`, end: new Date(Date.UTC(2026, n, 0)).toISOString().slice(0, 10),
    date: `2026-${mm}-05`, accrual: 40 + n, revenue: 100 * n, cost: 25 * n, collected: n >= 8 ? 58 * (n - 1) : 0,
  };
});

function document(org, rfc, row, sale) {
  const id = randomUUID(), fiscal = randomUUID().toUpperCase();
  const ref = (sale ? "V" : "C") + (100 + row.n);
  const base = sale ? row.revenue : row.cost;
  const tax = base * 16 / 100, amount = base + tax;
  const folder = sale ? "emitidas" : "cfdi/" + id;
  const path = `${org}/${folder}/${fiscal}.xml`;
  const issuer = sale ? rfc : "AAA010101AAA", recipient = sale ? "BBB010101BBB" : rfc;
  const xml = `<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" Version="4.0" Fecha="${row.date}T12:00:00" Folio="${ref}" SubTotal="${base}" Total="${amount}" Moneda="MXN" MetodoPago="PPD" FormaPago="99" TipoDeComprobante="I">
  <cfdi:Emisor Rfc="${issuer}" Nombre="Prueba"/><cfdi:Receptor Rfc="${recipient}" Nombre="Prueba"/>
  <cfdi:Conceptos><cfdi:Concepto ClaveProdServ="01010101" Cantidad="1" ValorUnitario="${base}" Descripcion="Flete" Importe="${base}"/></cfdi:Conceptos>
  <cfdi:Impuestos TotalImpuestosTrasladados="${tax}"><cfdi:Traslados><cfdi:Traslado Base="${base}" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="${tax}"/></cfdi:Traslados></cfdi:Impuestos>
  <cfdi:Complemento><tfd:TimbreFiscalDigital UUID="${fiscal}"/></cfdi:Complemento></cfdi:Comprobante>`;
  return { id, fiscal, ref, issuer, recipient, base, tax, amount, folder, path, xml, sale, date: row.date, n: row.n };
}

async function storeFiles(docs) {
  const token = jwt("service_role");
  const stored = await call("lc", "/storage/v1/bucket/facturas", { token });
  if (stored.status !== 200) {
    assert.ok([400, 404].includes(stored.status));
    const created = await call("lc", "/storage/v1/bucket", {
      method: "POST", token, body: { id: "facturas", name: "facturas", public: false },
    });
    assert.equal(created.status, 200, "Falta el bucket privado del laboratorio");
  } else assert.equal(stored.data.public, false);
  for (const doc of docs) {
    const put = await fetch(address("lc") + "/storage/v1/object/facturas/" + doc.path, {
      method: "POST", redirect: "error", body: doc.xml, signal: AbortSignal.timeout(30000),
      headers: { Authorization: "Bearer " + token, apikey: jwt("anon"), "content-type": "application/xml" },
    });
    assert.equal(put.status, 200, "XML de prueba");
  }
}

export async function makePair(label) {
  const pair = await reviewPair("year_");
  const { org, company, rfc } = pair;
  const bank = randomUUID(), ship = randomUUID(), client = randomUUID(), vendor = randomUUID(), cat = randomUUID();
  const rows = months.map(m => ({ ...m, item: randomUUID(), payment: randomUUID() }));
  const docs = rows.flatMap(m => [document(org, rfc, m, true), document(org, rfc, m, false)]);
  await storeFiles(docs);
  const setup = `CREATE TEMP TABLE docs AS SELECT * FROM jsonb_to_recordset(
    convert_from(decode('${Buffer.from(JSON.stringify(docs)).toString("base64")}','base64'),'UTF8')::jsonb)
    d(id uuid,fiscal text,ref text,issuer text,recipient text,base numeric,tax numeric,amount numeric,path text,
      xml text,sale boolean,date date,n integer);`;
  sql("lc", `BEGIN; SET LOCAL ROLE postgres;
    ${setup}
    INSERT INTO clientes(id,organization_id,nombre,email) VALUES('${client}','${org}','Cliente anual','year@example.test');
    INSERT INTO proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor)
      VALUES('${vendor}','${org}','Proveedor anual','Logistico','Naviera','Nacional');
    INSERT INTO presupuesto_categorias(id,organization_id,nombre) VALUES('${cat}','${org}','Flete anual');
    INSERT INTO embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado)
      VALUES('${ship}','${org}','${client}','ELIMP96226','Aéreo','Importación','Confirmado');
    INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
      VALUES('${bank}','${org}','Cuenta anual','BBVA','MXN',0,'2026-08-01');
    INSERT INTO facturas(id,organization_id,cliente_id,cliente_nombre,rfc_cliente,numero,embarque_id,
      fecha_emision,fecha_vencimiento,moneda,tipo_cambio,subtotal,iva,total,estado,metodo_pago)
      SELECT id,'${org}','${client}','Cliente anual',recipient,ref,'${ship}',date,date+45,'MXN',1,
      base,tax,amount,'Borrador','PPD' FROM docs WHERE sale;
    INSERT INTO conceptos_factura(factura_id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda)
      SELECT id,'${org}','${ship}','Flete',1,base,base,'MXN' FROM docs WHERE sale;
    UPDATE facturas f SET estado='Emitida',uuid_fiscal=d.fiscal,factura_xml_backup_path=d.path
      FROM docs d WHERE f.id=d.id AND f.organization_id='${org}' AND d.sale;
    INSERT INTO proveedor_facturas(id,organization_id,proveedor_id,categoria_presupuesto_id,embarque_id,
      folio_proveedor,moneda,subtotal,iva,total,estado,estado_aprobacion,fecha_emision,uuid_fiscal,archivo_xml_url,rfc_proveedor)
      SELECT id,'${org}','${vendor}','${cat}','${ship}',ref,'MXN',base,tax,amount,'Vigente','aprobada',
        date,fiscal,path,issuer FROM docs WHERE NOT sale;
    INSERT INTO conceptos_venta(id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda,created_at)
      VALUES ${rows.map(m => `('${m.item}','${org}','${ship}','Servicio ${m.n}',1,${m.accrual},${m.accrual},'MXN','${m.date} 15:00Z')`).join(",")};
    INSERT INTO pagos_factura(id,organization_id,factura_id,fecha_pago,monto,moneda,tipo_cambio,monto_aplicado_factura,
      forma_pago,cuenta_bancaria_id,referencia)
      VALUES ${rows.filter(m => m.collected).map(m => `('${m.payment}','${org}','${docs.find(d => d.sale && d.n === m.n - 1).id}',
        '${m.date}',${m.collected},'MXN',1,${m.collected},'Transferencia','${bank}','Parcial ${m.n}')`).join(",")};
    INSERT INTO bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,concepto,referencia,cargo,abono,saldo,
      hash_dedupe,origen,pago_factura_id,estado_conciliacion)
      SELECT organization_id,cuenta_bancaria_id,fecha_pago,'Depósito de prueba',referencia,0,monto,
        sum(monto) OVER (ORDER BY fecha_pago),id::text,'estado_cuenta',id,'Conciliado'
      FROM pagos_factura WHERE organization_id='${org}' AND cuenta_bancaria_id='${bank}';
    COMMIT;`);
  // Diario previo a la vinculación. Los 24 CFDI ya tienen póliza en la Bóveda.
  const accounts = [
    ["ar", "105", "ACTIVO", "role:receivable"], ["ap", "201", "PASIVO", "role:payable"],
    ["revenue", "401", "INGRESOS", "category:accrual_income:manual"], ["cost", "501", "COSTOS", "role:cost"],
    ["deferred", "106", "ACTIVO", "role:accrual_income"], ["bank", "102", "ACTIVO", "bank:" + bank],
    ["vatOut", "208", "PASIVO", "role:vat_pending_output"], ["vatIn", "119", "ACTIVO", "role:vat_pending_input"],
  ];
  sql("lp", `BEGIN;
    ${setup}
    INSERT INTO accounts(id,company_id,code,name,type,nature,level,is_affectable,sat_group_code,currency)
      VALUES ${accounts.map(([id, code, type]) => `('${company}${id}','${company}','${code}.01','${id}','${type}',
        '${["PASIVO","INGRESOS"].includes(type) ? "ACREEDORA" : "DEUDORA"}',2,true,'${code}.01','MXN')`).join(",")};
    INSERT INTO business_segments(id,company_id,code,name,is_active) VALUES('${company}air','${company}','AIR','Aéreo',true);
    INSERT INTO polizas(id,company_id,tipo,folio,fecha,ejercicio,periodo,concepto,cfdi_uuid,origin,review_status)
      SELECT '${company}'||ref,'${company}','DIARIO',n*2+sale::int,date+time '15:00',2026,n,ref,fiscal,'ADD_AUTO','APROBADA' FROM docs;
    INSERT INTO poliza_movements(id,poliza_id,account_id,account_code,account_name,cargo,abono,cfdi_uuid)
      SELECT gen_random_uuid()::text,'${company}'||d.ref,a.id,a.code,a.name,greatest(m.amount,0),greatest(-m.amount,0),d.fiscal
      FROM docs d CROSS JOIN LATERAL (VALUES
        (CASE WHEN d.sale THEN 'ar' ELSE 'ap' END, CASE WHEN d.sale THEN d.amount ELSE -d.amount END),
        (CASE WHEN d.sale THEN 'revenue' ELSE 'cost' END,CASE WHEN d.sale THEN -d.base ELSE d.base END),
        (CASE WHEN d.sale THEN 'vatOut' ELSE 'vatIn' END,CASE WHEN d.sale THEN -d.tax ELSE d.tax END)
      ) m(key,amount) JOIN accounts a ON a.company_id='${company}' AND a.id='${company}'||m.key;
    INSERT INTO cfdi_documents(id,company_id,uuid,fecha,tipo_comprobante,direction,emisor_rfc,emisor_nombre,
      receptor_rfc,receptor_nombre,concepto_principal,moneda,tipo_cambio,total,xml_raw,status_sat,metodo_pago,poliza_id,folio)
      SELECT '${company}'||fiscal,'${company}',fiscal,date,'I',CASE WHEN sale THEN 'EMITIDO' ELSE 'RECIBIDO' END,
         issuer,'Prueba',recipient,'Prueba','Flete','MXN',1,amount,xml,'VIGENTE','PPD','${company}'||ref,ref FROM docs;
    -- Respuesta SAT simulada, solo para los XML de estas dos empresas.
    INSERT INTO sat_watch(doc,company_id,uuid,due,checked_at,verified)
      SELECT id,company_id,upper(uuid),now()+interval '1 day',now(),status_sat FROM cfdi_documents WHERE company_id='${company}';
    INSERT INTO lc_mappings(company_id,key,account_id) VALUES
      ${accounts.map(([id,,, key]) => `('${company}','${key}','${company}${id}')`).join(",")};
    INSERT INTO lc_mappings(company_id,key,segment_id) VALUES('${company}','mode:Aéreo','${company}air');
    COMMIT;`);
  const keys = new Map(docs.map(d => [d.id, d.ref]));
  for (const row of rows) {
    keys.set(row.item, "service-" + row.n);
    if (row.collected) keys.set(row.payment, "deposit-" + row.n);
  }
  await pair.check("connect", { code: await pair.rpc("lc_issue_code"), cutoff: pair.cutoff });
  assert.equal((await pair.check("status")).link.state, "paused");
  return { ...pair, label, bank, ship, rows, docs, keys };
}
