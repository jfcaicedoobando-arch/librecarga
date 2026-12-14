import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { assertLocalDocker, containerName, docker, net, paq } from "../../local-docker.mjs";
import { fixture } from "../../local-fixtures.mjs";

assertLocalDocker();
assert.equal(net, "pc-puente-interno");
assert.equal(docker(["network", "inspect", net, "--format", "{{.Internal}}"]).stdout.trim(), "true");
export const { org, company } = fixture;
export const literal = value => "'" + JSON.stringify(value).replaceAll("'", "''") + "'::jsonb";
export function db(key, query) {
  const name = containerName(key, "db");
  const names = docker(["inspect", "--format", "{{json .NetworkSettings.Networks}}", name]).stdout;
  assert.deepEqual(Object.keys(JSON.parse(names)), [net]);
  const command = ["exec", "-i", name, "psql", "-U", key === "lc" ? "postgres" : "supabase_admin",
    "-d", "postgres", "-XqAt", "-v", "ON_ERROR_STOP=1"];
  return docker(command, { input: "BEGIN;\n" + query + ";\nROLLBACK;" }).stdout.trim();
}

const installed = db("lp", "SELECT to_regprocedure('public.lc_guard_invoice()') IS NOT NULL");
export const guard = installed === "t" ? "" : readFileSync(
  path.join(paq, "supabase/migrations/20261227000015_librecarga_cfdi_enlace.sql"), "utf8",
);
assert.equal(db("lp", "SELECT count(*) FROM lc_links WHERE company_id='" + company + "' AND active"), "1");
export const catalog = JSON.parse(db("lp", `SELECT jsonb_build_object(
 'accounts',(SELECT jsonb_agg(jsonb_build_object(
   'companyId',company_id,'id',id,'code',code,'name',name,'satGroupCode',sat_group_code,
   'currency',currency,'isAffectable',is_affectable,'nature',nature,'type',type
 )) FROM accounts WHERE company_id='${company}'),
 'mappings',(SELECT jsonb_agg(to_jsonb(m)) FROM lc_mappings m WHERE company_id='${company}'))`));
export const template = db("lp", `SELECT xml_raw FROM cfdi_documents
 WHERE company_id='${company}' AND uuid='FC112233-0000-4000-8000-000000000724'`);
export const authorization = `SELECT * INTO STRICT l FROM lc_links WHERE company_id='${company}' AND active;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(
    SELECT reviewed_by FROM lc_proposals WHERE company_id=l.company_id AND status='approved'
     AND kind='sale' AND data->>'reference'='PC724' LIMIT 1
 ))::text,true);`;
export const newInvoice = (src,fiscal,method,description="Flete",iva=16,own=0) => `
INSERT INTO facturas(id,organization_id,cliente_id,cliente_nombre,rfc_cliente,numero,embarque_id,
 fecha_emision,fecha_vencimiento,moneda,subtotal,iva,total,estado,metodo_pago)
SELECT '${src}',organization_id,cliente_id,cliente_nombre,rfc_cliente,'VTA911',embarque_id,
 fecha_emision,fecha_vencimiento,moneda,subtotal,${iva},subtotal+${iva},'Borrador','${method}'
 FROM facturas WHERE organization_id='${org}' AND id='83380000-0000-4000-8000-000000000723';
INSERT INTO conceptos_factura(factura_id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda,tipo_iva)
SELECT id,organization_id,embarque_id,d.name,1,d.value,d.value,'MXN','${iva?"gravado_16":"no_objeto"}'
 FROM facturas CROSS JOIN (VALUES ('${description}',100-${own}),('Flete',${own})) d(name,value)
 WHERE id='${src}' AND d.value>0;
UPDATE facturas SET estado='Emitida',uuid_fiscal='${fiscal}',
 factura_xml_backup_path='${org}/emitidas/${fiscal}.xml' WHERE id='${src}';`;
