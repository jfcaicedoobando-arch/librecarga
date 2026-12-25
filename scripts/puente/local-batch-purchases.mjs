/** Synthetic PPD purchases. Both gateways must be local and cron must be off. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { reviewPair } from "./local-review-pair.mjs";
import { sql } from "./local-docker.mjs";
import { address } from "./local-fixtures.mjs";
import { jwt } from "./local-config.mjs";

const { company, org, check, cutoff, rpc, rfc, count } = await reviewPair("batch_");
await check("connect", { code: await rpc("lc_issue_code"), cutoff });
const supplier = "CCC010101CC1", vendor = randomUUID(), category = randomUUID();
const sample = [];
for (const n of [1, 2, 3]) {
  const id = randomUUID(), uuid = randomUUID().toUpperCase(), base = n * 100, iva = n * 16;
  const date = "2026-04-1" + n, folio = "TEST" + n, path = `${org}/cfdi/${id}/${uuid}.xml`;
  const transfer =
    `<cfdi:Traslados><cfdi:Traslado Base="${base}" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="${iva}"/></cfdi:Traslados>`;
  const xml =
    `<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" Version="4.0" Fecha="${date}T12:00:00" Folio="${folio}" SubTotal="${base}" Total="${
      base + iva
    }" Moneda="MXN" TipoCambio="1" MetodoPago="PPD" FormaPago="99" TipoDeComprobante="I">
    <cfdi:Emisor Rfc="${supplier}" Nombre="Proveedor de prueba"/><cfdi:Receptor Rfc="${rfc}" Nombre="Empresa de prueba" UsoCFDI="G03"/>
    <cfdi:Conceptos><cfdi:Concepto ClaveProdServ="78101701" Cantidad="1" ValorUnitario="${base}" Descripcion="TRANSPORTE MARITIMO DE CARGA" Importe="${base}" ObjetoImp="02"><cfdi:Impuestos>${transfer}</cfdi:Impuestos></cfdi:Concepto></cfdi:Conceptos>
    <cfdi:Impuestos TotalImpuestosTrasladados="${iva}">${transfer}</cfdi:Impuestos><cfdi:Complemento><tfd:TimbreFiscalDigital UUID="${uuid}"/></cfdi:Complemento></cfdi:Comprobante>`;
  const response = await fetch(address("lc") + "/storage/v1/object/facturas/" + path, {
    method: "POST",
    body: xml,
    headers: {
      Authorization: "Bearer " + jwt("service_role"),
      apikey: jwt("anon"),
      "content-type": "application/xml",
    },
  });
  assert.equal(response.status, 200);
  sample.push({ id, uuid, base, iva, date, path, folio, xml });
}
const seed = `CREATE TEMP TABLE operations AS SELECT * FROM jsonb_to_recordset(
  convert_from(decode('${Buffer.from(JSON.stringify(sample)).toString("base64")}','base64'),'UTF8')::jsonb)
  t(id uuid,uuid text,base numeric,iva numeric,date date,path text,folio text,xml text);`;
sql(
  "lc",
  `BEGIN; SET LOCAL ROLE postgres;
  ${seed}
  INSERT INTO proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor) VALUES
    ('${vendor}','${org}','Proveedor de prueba','Logistico','Naviera','Nacional');
  INSERT INTO presupuesto_categorias(id,organization_id,nombre) VALUES('${category}','${org}','Compras locales');
  INSERT INTO proveedor_facturas(id,organization_id,proveedor_id,categoria_presupuesto_id,folio_proveedor,moneda,
    subtotal,iva,total,estado,estado_aprobacion,fecha_emision,uuid_fiscal,rfc_proveedor,tipo_cambio_usd,archivo_xml_url)
    SELECT id,'${org}','${vendor}','${category}',folio,'MXN',base,iva,base+iva,'Vigente','aprobada',date,uuid,'${supplier}',1,path
    FROM operations;
  COMMIT;`,
);
sql(
  "lp",
  `BEGIN;
  ${seed}
  INSERT INTO accounts(id,company_id,code,name,type,nature,level,is_affectable,sat_group_code,initial_balance,currency)
    VALUES('${company}_p','${company}','201-01-001','Proveedores','PASIVO','ACREEDORA',3,true,'201.01',0,'MXN'),
      ('${company}_t','${company}','119-01-001','IVA pendiente','ACTIVO','DEUDORA',3,true,'119.01',0,'MXN'),
      ('${company}_c','${company}','501-01-001','Flete marítimo','COSTOS','DEUDORA',3,true,'501.01',0,'MXN'),
      ('${company}_g','${company}','601-01-003','General','GASTOS','DEUDORA',3,true,'601.01',0,'MXN');
  INSERT INTO lc_mappings(company_id,key,account_id) VALUES('${company}','role:cost','${company}_c'),
    ('${company}','role:payable','${company}_p');
  INSERT INTO cfdi_documents(id,company_id,uuid,fecha,tipo_comprobante,direction,emisor_rfc,emisor_nombre,
    receptor_rfc,receptor_nombre,concepto_principal,moneda,tipo_cambio,total,subtotal,iva_trasladado,xml_raw,status_sat,metodo_pago,folio)
    SELECT id::text,'${company}',uuid,date,'I','RECIBIDO','${supplier}','Proveedor de prueba','${rfc}','Empresa de prueba',
      'TRANSPORTE MARITIMO DE CARGA','MXN',1,base+iva,base,iva,xml,'VIGENTE','PPD',folio FROM operations;
  COMMIT;`,
);
await check("seed", { historyMonth: null, cutoff });
await check("resume", { historyMonth: null, cutoff });
assert.equal((await check("sync")).failed, 0);
await check("pause");
assert.equal(count(), 3);
assert.equal(
  sql(
    "lp",
    `SELECT count(*) FROM lc_proposals WHERE company_id='${company}' AND status='pending'
  AND kind='purchase' AND poliza_id IS NULL`,
  ),
  "3",
);
console.log("Tres compras PPD de control llegaron a la Bóveda sin afectar el diario.");
