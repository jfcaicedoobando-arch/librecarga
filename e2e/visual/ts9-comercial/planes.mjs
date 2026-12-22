import assert from "node:assert/strict";
import { assertLocalDocker, sql } from "../../../scripts/puente/local-docker.mjs";
import { fixture } from "../../../scripts/puente/local-fixtures.mjs";

assertLocalDocker();
assert.equal(sql("lc", "select to_regclass('puente_test.migrations') is not null"), "t");

// Las lecturas conservan filtros, paginación y RLS de los servicios. Solo se
// omiten disparadores durante el relleno sintético de relaciones independientes.
const seed = String.raw`
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='20s';
CREATE TEMP TABLE muestra ON COMMIT DROP AS
  SELECT i, organization_id AS org, user_id AS actor
  FROM organization_members CROSS JOIN generate_series(1,20000) AS i
  WHERE organization_id IN ('${fixture.org}', '${fixture.otherOrg}') AND role='admin_org';
SELECT actor, org FROM muestra WHERE org = '${fixture.org}' AND i=1 \gset
SET LOCAL session_replication_role=replica;
INSERT INTO cotizaciones(organization_id,folio,modo,tipo,created_at,oportunidad_id,deleted_at)
  SELECT org,'TS9-'||right(org::text,1)||'-'||i,'Marítimo','Importación',
         now()-(20000-i)*CASE WHEN org=:'org' THEN interval '730 days' ELSE interval '60 days' END /20000,
         md5(org::text||'-op-'||(i%1000))::uuid,CASE WHEN i%10=0 THEN now() END FROM muestra;
INSERT INTO costeo_tarifas(organization_id,agente_id,modo,aeropuerto_origen,aeropuerto_destino,
                           vigente_desde,vigente_hasta,flete_base,solicitud_pricing_id)
  SELECT org,actor,'Aéreo','PVG','MEX',current_date-30,current_date+30,150,
         md5(org::text||'-sol-'||(i%5000))::uuid FROM muestra;
INSERT INTO conceptos_costo(organization_id,embarque_id,concepto,monto)
  SELECT org,md5(org::text||'-emb-'||(i%1000))::uuid,'Flete',150 FROM muestra;
INSERT INTO notificaciones_internas(organization_id,usuario_id,tipo,titulo,mensaje,leida,created_at)
  SELECT org,actor,'aviso','Logística','Entrega',i%4<>0,now()-i*interval '1 minute' FROM muestra;
SET LOCAL session_replication_role=origin;
ANALYZE cotizaciones, costeo_tarifas, conceptos_costo, notificaciones_internas;
`;
const ids = Array.from({ length: 200 }, (_, i) => `md5(:'org'||'-sol-${i}')::uuid`);
const kpi = `SELECT count(*) FROM cotizaciones WHERE organization_id=:'org' AND deleted_at IS NULL
    AND estado NOT IN ('Vencida','Archivada') AND created_at >= now()-interval '30 days'`;
const queries = {
  crm: `SELECT id,folio,estado,modo,embarque_id,created_at FROM cotizaciones
    WHERE oportunidad_id=md5(:'org'||'-op-1')::uuid AND deleted_at IS NULL ORDER BY created_at DESC`,
  historial730: kpi,
  nueva60: kpi,
  pricing: `SELECT id,solicitud_pricing_id FROM costeo_tarifas WHERE organization_id=:'org'
    AND solicitud_pricing_id IN (${ids.join(",")}) ORDER BY id LIMIT 1000`,
  embarques: `SELECT id,embarque_id,concepto,proveedor_nombre,moneda,monto,origen,cotizacion_costo_origen_id,estado_liquidacion
    FROM conceptos_costo WHERE embarque_id=md5(:'org'||'-emb-1')::uuid AND deleted_at IS NULL ORDER BY id LIMIT 1000`,
  avisos: `SELECT * FROM notificaciones_internas WHERE usuario_id=:'actor' AND organization_id=:'org' AND leida=false
    ORDER BY created_at DESC,id LIMIT 50`,
};
const explain = (name, query) =>
  `\\echo BLOCK ${name}\nEXPLAIN (ANALYZE, BUFFERS, WAL, FORMAT JSON) ${query};\n`;
const auth = org => String.raw`
RESET ROLE;
SELECT actor, org FROM muestra WHERE org='${org}' AND i=1 \gset
SELECT set_config('request.jwt.claims',json_build_object('sub',:'actor','role','authenticated')::text,true) AS claims \gset
SET LOCAL ROLE authenticated;
`;
function run(mode, i) {
  let statement = "";
  for (const [name, query] of Object.entries(queries)) {
    if (name === "nueva60") statement += auth(fixture.otherOrg);
    if (name === "pricing") statement += auth(fixture.org);
    statement += explain(mode + name, query);
  }

  const ids = Array.from({ length:100 }, (_, n) => `md5('ts9-${mode}-${i}-${n}')::uuid`).join(",");
  statement += explain(mode + "alta", `INSERT INTO cotizaciones(id,organization_id,folio,modo,tipo)
    SELECT id,:'org','TS9-'||id::text,'Marítimo','Importación' FROM unnest(ARRAY[${ids}]) AS id RETURNING id`);
  statement += explain(mode + "edicion", `UPDATE cotizaciones SET notas='actualizado'
    WHERE organization_id=:'org' AND id IN (${ids}) RETURNING id`);
  statement += explain(mode + "papelera", `UPDATE cotizaciones SET deleted_at=now()
    WHERE organization_id=:'org' AND id IN (${ids}) RETURNING id`);
  return statement;
}
// El índice candidato solo existe dentro de la transacción de este laboratorio.
const compare = `RESET ROLE;
CREATE INDEX ts9_cotizaciones_org_fecha ON cotizaciones(organization_id,created_at) WHERE deleted_at IS NULL;
`;
// Alternar el orden y revertir cada ensayo limita el sesgo por calentamiento.
// El primer par solo sirve para calentar cachés y comprobar el tamaño.
let script = seed + auth(fixture.org) + "SELECT current_user, current_user_org_id();\n";
for (let i=0; i<6; i++) {
  for (const mode of i % 2 ? ["candidato_", ""] : ["", "candidato_"]) {
    script += "SAVEPOINT ensayo;\n";
    if (mode) script += compare + auth(fixture.org);
    if (mode && i === 0) script += "\\echo BLOCK bytes\nSELECT pg_relation_size('ts9_cotizaciones_org_fecha');\n";
    script += run(mode, i) + "ROLLBACK TO ensayo; RELEASE ensayo;\n";
  }
}
const [who, ...blocks] = sql("lc", script + "ROLLBACK;").split(/^BLOCK /m);
assert.equal(who.trim(), "authenticated|" + fixture.org);
assert.equal(blocks.length, 12 * (Object.keys(queries).length + 3) + 1);

function scans(plan) {
  const fromTable = plan["Index Name"] || plan["Relation Name"] ? [plan["Index Name"] ?? plan["Node Type"]] : [];
  return [...fromTable, ...(plan.Plans ?? []).flatMap(scans)];
}
const results = Object.groupBy(blocks, block => block.split("\n")[0].trim());
for (const [name, blocks] of Object.entries(results)) {
  if (name === "bytes") {
    console.log("Índice candidato", Number(blocks[0].split("\n")[1]), "bytes");
    continue;
  }
  const runs = blocks.slice(1).map(block => JSON.parse(block.slice(block.indexOf("\n")))[0]);
  const median = runs.sort((a, b) => a["Execution Time"] - b["Execution Time"])[2];
  const plan = median.Plan;
  const operation = name.replace(/^candidato_/, "");
  const expectedRows = { crm:20, historial730:1, nueva60:1, pricing:800, embarques:20, avisos:50, alta:100, edicion:100, papelera:100 };
  assert.ok(runs.every(({ Plan }) => Plan["Actual Rows"] === expectedRows[operation]), name);
  console.log(name, median["Execution Time"], "ms", plan["Shared Hit Blocks"], "hits", plan["Shared Read Blocks"], "reads",
    runs.map(r => r.Plan["WAL Bytes"]).sort((a,b) => a-b)[2], "WAL", ...new Set(scans(plan)));
}
