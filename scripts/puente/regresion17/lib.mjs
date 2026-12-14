import { authorization, catalog, company as co, db, literal as j, org } from "../regresion19/ventas/lab.mjs";
import {
  buildLibreCargaProposal as build,
  initialReviewDate as date,
} from "../../../../LibrePaq/src/lib/librecarga/propuesta.ts";
import assert from "node:assert/strict";
export { assert, authorization, build, catalog, co, date, db, j, org };
export const id = () => crypto.randomUUID();
export const bank = "83380000-0000-4000-8000-000000000731",
  supplier = "83380000-0000-4000-8000-000000000824",
  doc = "83380000-0000-4000-8000-000000000827";
for (const key of ["lc", "lp"]) {
  assert.equal(db(key, "SHOW cron.launch_active_jobs"), "off");
  assert.equal(db(key, "SHOW server_version_num").slice(0, 2), "17");
}
export const lc = (test, vars = "") =>
  JSON.parse(db(
    "lc",
    `
 CREATE TEMP TABLE results(k text, v jsonb);
 DO $$ DECLARE o uuid:='${org}'; u uuid; b uuid:='${bank}'; d uuid:='${doc}'; s uuid:='${supplier}'; n uuid:=gen_random_uuid(); x uuid; y uuid; cut date:='2026-11-01'; lastday date:='2026-11-30'; today date:=fecha_negocio_mx(); cur jsonb; ${vars}
 BEGIN
 SELECT user_id INTO STRICT u FROM organization_members WHERE organization_id=o AND role='admin_org';
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',u)::text,true);
 ${test}
 END $$;
 SELECT jsonb_object_agg(k,v) FROM results;`,
  ));
export const lp = (test, seed = "", vars = "") =>
  JSON.parse(db(
    "lp",
    `
 CREATE TEMP TABLE results(k text, v jsonb);
 ${seed}
 DO $$ DECLARE l lc_links; ack jsonb; ev uuid; c text:='${co}'; period_end date:='2026-11-30'; pol text; msg text; ${vars}
 BEGIN ${authorization}
 ${test}
 END $$;
 SELECT jsonb_object_agg(k,v) FROM results;`,
  ));
export function mappings(rows) {
  const ctx = {
    ...structuredClone(catalog),
    companyId: co,
    companyRfc: "PCO010101AA1",
    parties: [],
    documents: [],
    segments: [{ id: "pc_extranjero_mar827", companyId: co, isActive: true }, {
      id: "pc_ui_e2e_mar",
      companyId: co,
      isActive: true,
    }],
    locked: false,
  };
  let seed = "";
  for (const [key, code, type, cur = "MXN"] of rows) {
    const id = "cross_" + code, nature = ["PASIVO", "INGRESOS"].includes(type) ? "ACREEDORA" : "DEUDORA";
    const sat = code.slice(0, 3) + ".90";
    ctx.accounts.push({
      id,
      companyId: co,
      code,
      name: id,
      type,
      nature,
      currency: cur,
      isAffectable: true,
      satGroupCode: sat,
    });
    ctx.mappings = ctx.mappings.filter((m) => m.key !== key);
    ctx.mappings.push({ company_id: co, key, account_id: id });
    seed +=
      `INSERT INTO accounts(id,company_id,code,name,type,nature,level,is_affectable,sat_group_code,currency) VALUES('${id}','${co}','${code}','${id}','${type}','${nature}',3,true,'${sat}','${cur}');
   INSERT INTO lc_mappings(company_id,key,account_id) VALUES('${co}','${key}','${id}') ON CONFLICT (company_id,key) DO UPDATE SET account_id=excluded.account_id;`;
  }
  return { ctx, seed };
}
export const event = (kind, source, data, version = 1) => ({
  kind,
  source,
  data,
  version,
  company_id: co,
  status: "pending",
  id: id(),
});
export const ingest = (p) =>
  `ev:='${p.id}';ack:=lc_receive(l.token_hash,jsonb_build_object('id',ev,'org',l.org_id,'kind','${p.kind}','source','${p.source}','version',${p.version},'data',${
    j(p.data)
  }));`;
export const plan = (p, ctx, fecha = date(p), opts = {}) =>
  build(p, { ...ctx, options: { date: fecha, ...opts } });
export const review = (p, pl) =>
  `ack:=lc_review(c,'${p.id}','approve',null,${j(pl.poliza)},${j(pl.movements)},${
    pl.cfdi ? j(pl.cfdi) : "NULL"
  });`;
export const out = (k, v) => `INSERT INTO results VALUES('${k}',to_jsonb(${v}));`;
export const state = (k) =>
  out(
    k,
    `(SELECT jsonb_build_object('status',status,'prior',previous_poliza_id IS NOT NULL,'reason',reason) FROM lc_proposals WHERE id=ev)`,
  );
export const log = (code, obj) => console.log(JSON.stringify({ code, ...obj }));
