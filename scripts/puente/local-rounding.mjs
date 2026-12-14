// Ejecutar con Bun en el laboratorio local, tras aprobar PC-FOREIGN-827.
// El modo --candidate ensaya 0163 sólo dentro de la transacción si aún no está instalada.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertLocalDocker, containerName, docker, net, sql } from "./local-docker.mjs";
import { fixture } from "./local-fixtures.mjs";
import { buildLibreCargaProposal as build } from "../../../LibrePaq/src/lib/librecarga/propuesta.ts";

assertLocalDocker();
assert.equal(docker(["network", "inspect", "--format", "{{.Internal}}", net]).stdout.trim(), "true");
for (const key of ["lc", "lp"]) {
  const connected = docker(["inspect", "--format", "{{json .NetworkSettings.Networks}}", containerName(key, "db")]);
  assert.deepEqual(Object.keys(JSON.parse(connected.stdout)), [net]);
}
const { org, company } = fixture;
const smallLastPayment = process.argv.includes("--last-cent");
const migration = process.argv.includes("--candidate") &&
    sql("lc", "SELECT to_regprocedure('public.lp_refresh_applications()') IS NULL") === "t"
  ? readFileSync(new URL("../../drizzle/migrations/0163_librepaq_parciales.sql", import.meta.url), "utf8")
  : "";
const lc = (input) => docker([
  "exec", "-i", containerName("lc", "db"), "psql", "-U", "postgres", "-d", "postgres", "-XqAt",
  "-v", "ON_ERROR_STOP=1",
], { input: `BEGIN;\n${migration}\n${input}\nROLLBACK;` }).stdout;
const literal = (value) => "'" + JSON.stringify(value).replaceAll("'", "''") + "'::jsonb";
const payments = JSON.parse(lc(`
CREATE TEMP TABLE parts(n int, id uuid, day date);
DO $$
DECLARE
  bank uuid:=gen_random_uuid(); invoice uuid:='83380000-0000-4000-8000-000000000827';
  payment uuid; amount numeric; day date; sender uuid:='${org}';
BEGIN
  INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
  VALUES(bank,sender,'Prueba parcial USD','BBVA','USD',2000,'2026-11-01');
  FOR i IN 1..2 LOOP
    amount:=CASE WHEN i=1 THEN ${smallLastPayment ? "1999.71" : "50.01"}
      ELSE ${smallLastPayment ? "0.29" : "1949.99"} END;
    day:=date '2026-11-24'+i;
    INSERT INTO pagos_proveedor(organization_id,proveedor_factura_id,fecha_pago,monto,moneda,tipo_cambio_usd,
      monto_en_moneda_factura,metodo_pago,cuenta_bancaria_id,referencia)
    VALUES(sender,invoice,day,amount,'USD',18.5,amount,'Transferencia',bank,'Prueba USD '||i)
    RETURNING id INTO payment;
    INSERT INTO parts VALUES(i,payment,day);
  END LOOP;
END $$;
SELECT jsonb_agg(jsonb_build_object('source',id,'data',lp_source('${org}','payment',id::text,'2026-11-01'),
  'cxp',lp_balances('${org}',day)->'cxp') ORDER BY n) FROM parts;
`));
assert.equal(payments[0].data.applications[0].appliedMxn, smallLastPayment ? 36994.63 : 925.18);
assert.equal(payments[1].data.applications[0].appliedMxn, undefined);

const bankKey = "bank:" + payments[0].data.bankId;
const catalog = JSON.parse(sql("lp", `SELECT jsonb_build_object(
  'accounts',(SELECT jsonb_agg(jsonb_build_object('companyId',company_id,'id',id,'code',code,'name',name,
    'currency',currency,'isAffectable',is_affectable,'nature',nature,'type',type))
    FROM accounts WHERE company_id='${company}'),
  'mappings',(SELECT jsonb_agg(to_jsonb(m)) FROM lc_mappings m WHERE company_id='${company}'))`));
const bankId = "qa_bank_" + crypto.randomUUID(), roundId = "qa_round_" + crypto.randomUUID();
const common = { companyId: company, isAffectable: true, nature: "DEUDORA" };
catalog.accounts.push(
  { ...common, id: bankId, code: "102-01-999", name: "Banco USD de prueba", currency: "USD", type: "ACTIVO" },
  { ...common, id: roundId, code: "601-01-999", name: "Redondeo", currency: "MXN", type: "GASTOS" },
);
catalog.mappings = catalog.mappings.filter((m) => m.key !== "role:rounding");
catalog.mappings.push(
  { company_id: company, key: bankKey, account_id: bankId },
  { company_id: company, key: "role:rounding", account_id: roundId },
);
let query = `BEGIN;
INSERT INTO accounts(id,company_id,code,name,type,nature,level,sat_group_code,currency,is_affectable) VALUES
  ('${bankId}','${company}','102-01-999','Banco USD de prueba','ACTIVO','DEUDORA',3,'102.01','USD',true),
  ('${roundId}','${company}','601-01-999','Redondeo','GASTOS','DEUDORA',3,'601.01','MXN',true);
INSERT INTO lc_mappings(company_id,key,account_id) VALUES
  ('${company}','${bankKey}','${bankId}'),('${company}','role:rounding','${roundId}')
  ON CONFLICT (company_id,key) DO UPDATE SET account_id=excluded.account_id;
DO $$
DECLARE l lc_links; reviewer uuid; e uuid; ack jsonb;
BEGIN
 SELECT * INTO STRICT l FROM lc_links WHERE company_id='${company}' AND active;
 SELECT reviewed_by INTO STRICT reviewer FROM lc_proposals WHERE company_id=l.company_id AND kind='purchase'
   AND data->>'reference'='PC-FOREIGN-827' AND status='approved';
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',reviewer,'role','authenticated')::text,true);
`;
for (const { source, data, cxp } of payments) {
  const plan = build(
    { kind: "payment", status: "pending", data, company_id: company, source },
    { ...catalog, companyId: company, parties: [], documents: [], locked: false, options: { date: data.date } },
  );
  query += `
   e:=gen_random_uuid();
   PERFORM lc_receive(l.token_hash,jsonb_build_object('id',e,'org',l.org_id,'kind','payment',
    'source','${source}','version',1,'data',${literal(data)}));
   ack:=lc_review(l.company_id,e,'approve',null,${literal(plan.poliza)},${literal(plan.movements)});
   IF ack->>'status' IS DISTINCT FROM 'approved'
     OR (lc_balances(l.company_id,'${data.date}')->>'cxp')::numeric IS DISTINCT FROM ${cxp}
     THEN RAISE EXCEPTION 'CxP no concilia al ${data.date}'; END IF;
  `;
}
const sums = JSON.parse(sql("lp", query + `
END $$;
SELECT jsonb_build_array(sum(abono_me) FILTER(WHERE account_id='${bankId}'),
   sum(abono) FILTER(WHERE account_id='${bankId}'), sum(cargo) FILTER(WHERE account_id='${roundId}'))
 FROM poliza_movements WHERE account_id IN ('${bankId}','${roundId}');
ROLLBACK;`));
assert.deepEqual(sums, [2000, 37000.01, 0.01]);
console.log("CxP conciliada en los dos cortes, USD 2,000 de banco, MXN 0.01 de redondeo.", payments.map(p => p.data.amount));

lc(`
DO $$
DECLARE
 sender uuid:='${org}'; invoice uuid:='83380000-0000-4000-8000-000000000827';
 bank uuid:=gen_random_uuid(); later uuid; before_data jsonb; after_data jsonb;
BEGIN
 INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(bank,sender,'Prueba retroactiva USD','BBVA','USD',2000,'2026-11-01');
 INSERT INTO pagos_proveedor(organization_id,proveedor_factura_id,fecha_pago,monto,moneda,tipo_cambio_usd,
   monto_en_moneda_factura,metodo_pago,cuenta_bancaria_id,referencia)
 VALUES(sender,invoice,'2026-11-26',50.01,'USD',18.5,50.01,'Transferencia',bank,'Pago 26') RETURNING id INTO later;
 before_data:=lp_source(sender,'payment',later::text,'2026-11-01');
 UPDATE lp_outbox SET status='pending',payload=before_data WHERE org=sender AND kind='payment' AND source=later::text;
 INSERT INTO pagos_proveedor(organization_id,proveedor_factura_id,fecha_pago,monto,moneda,tipo_cambio_usd,
   monto_en_moneda_factura,metodo_pago,cuenta_bancaria_id,referencia)
 VALUES(sender,invoice,'2026-11-25',0.01,'USD',18.5,0.01,'Transferencia',bank,'Pago 25');
 after_data:=lp_source(sender,'payment',later::text,'2026-11-01');
 IF (before_data#>>'{applications,0,appliedMxn}')::numeric IS DISTINCT FROM 925.18
   OR after_data#>'{applications,0,appliedMxn}' IS NOT NULL
   OR (SELECT count(*) FROM lp_outbox WHERE org=sender AND kind='payment' AND source=later::text
      AND status='queued' AND payload IS NULL)<>1
   THEN RAISE EXCEPTION 'No se actualizó la parcialidad afectada por el pago anterior'; END IF;
END $$;`);
console.log("La aplicación retroactiva dejó una nueva versión para revisar.");
