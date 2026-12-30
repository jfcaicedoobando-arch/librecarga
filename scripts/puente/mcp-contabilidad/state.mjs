import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fixture, user, login, call } from "../local-fixtures.mjs";
import { sql } from "../local-docker.mjs";
import { legacy } from "./restricted.mjs";
import { setup, onlyLocal } from "./lab.mjs";
import { keyFor } from "./client.mjs";
import { A, B, account, journal, rfc, org, doc } from "./fixtures.mjs";

export const C = "pc_empresa_c";
export const sha = (value) =>
  createHash("sha256")
    .update(typeof value === "string" ? value : JSON.stringify(value))
    .digest("hex");
const trigger = readFileSync(new URL("observe.sql", import.meta.url), "utf8");
const marked = `DO $$ BEGIN IF current_setting('cron.launch_active_jobs')<>'off' OR
  (SELECT count(*) FROM puente_test.migrations)<200 OR session_user<>'supabase_admin' THEN RAISE EXCEPTION 'Fuera del laboratorio';END IF;END $$;`;
export const claims = `SELECT set_config('request.jwt.claims',json_build_object('sub',user_id,'role','authenticated')::text,true)
  FROM companies WHERE id='${A}';`;
const local = `BEGIN; ${marked} SET LOCAL mcp60.seed='qa-local';`;
const keys = ["lc", "lp"];
export function change(key, body) {
  assert.ok(keys.includes(key));
  return sql(key, local + (key === "lp" ? claims : "") + body + "; COMMIT;");
}
export function reset() {
  for (const k of keys) change(k, "SELECT mcp60.restore()");
}
const watched = {
  lp: [
    "polizas",
    "poliza_movements",
    "accounts",
    "cfdi_documents",
    "poliza_cfdis",
    "fiscal_evidence",
    "bank_statement_lines",
    "bank_statement_matches",
    "lc_links",
    "lc_mappings",
    "lc_changes",
    "lc_proposals",
    "erp27_bank_evidence",
    "erp27_bank_origin",
    "erp27_bank_imports",
    "erp27_matches",
    "erp27_reviews",
    "erp27_mcp_requests",
    "erp27_xml_transfers",
    "erp27_rep_transfers",
    "rebuild_accounts",
    "rebuild_journals",
    "rebuild_lines",
    "rebuild_parts",
    "rebuild_posted",
    "rebuild_years",
    "rebuild_runs",
    "rebuild_access",
    "lc_monthly_snapshots",
    "sat_checks",
    "storage.objects",
  ],
  lc: [
    "lp_connections",
    "lp_outbox",
    "mcp_solicitudes",
    "mcp_propuestas_rep",
    "banco_aplicaciones",
    "banco_evidencias",
    "facturas",
    "pagos_factura",
    "storage.objects",
  ],
};
function inventory(k) {
  const rows = watched[k].map(
    (t) => `SELECT '${t}' name,count(*) n,coalesce(md5(string_agg(h,'' ORDER BY h)),'') h FROM
    (SELECT md5(to_jsonb(x)::text) h FROM ${t} x) q`,
  );
  const result = JSON.parse(
    sql(
      k,
      `SELECT json_build_object('attempts',(SELECT is_called FROM mcp60.attempts),
    'hashes',(SELECT json_object_agg(name,json_build_array(n,h)) FROM (${rows.join(" UNION ALL ")}) q),
    'paused',${
      k === "lp"
        ? `(SELECT bool_and(source_paused) FROM lc_links WHERE company_id='${A}')`
        : `(SELECT state='paused' FROM lp_connections WHERE org='${org}')`
    })`,
    ),
  );
  assert.equal(result.attempts, false, "Intento de escritura en " + k);
  assert.equal(result.paused, true, "Envíos activos en " + k);
  return {
    sha: sha(result.hashes),
    rows: Object.fromEntries(Object.entries(result.hashes).map(([t, [n]]) => [t, n])),
  };
}
export function snapshot() {
  return { lp: inventory("lp"), lc: inventory("lc") };
}

export async function establish(edge) {
  await onlyLocal();
  for (const k of keys)
    assert.equal(sql(k, "select to_regnamespace('mcp60') is null"), "t", "Laboratorio ya marcado");
  const cid = await user("lp", "lp-owner-c");
  const independent = await legacy(cid);
  const session = await setup();
  const other = await login("lp", "lp-owner-b");
  const staff = await login("lp", "lp-contador");
  sql(
    "lp",
    `BEGIN; ${marked}
    INSERT INTO organizations(id,name,owner_user_id) VALUES('qa-c','Empresa independiente','${cid}') ON CONFLICT DO NOTHING;
    INSERT INTO companies(id,user_id,organization_id,name,rfc,regimen_fiscal,codigo_postal)
      VALUES('${C}','${cid}','qa-c','Independiente C','${rfc}','601','64000') ON CONFLICT DO NOTHING;
    ${independent.sql}
    UPDATE auth.users SET raw_user_meta_data=coalesce(raw_user_meta_data,'{}'::jsonb)||jsonb_build_object('workspace_id','ws_'||left(id::text,8));
    UPDATE user_profiles SET whatsapp_prompt_dismissed_at='2026-01-01';
    UPDATE companies SET current_year=2026,current_period=11 WHERE id IN ('${A}','${B}','${C}');
    UPDATE companies SET name='Empresa MCP B' WHERE id='${B}';
    INSERT INTO fiscal_firms(workspace_id,owner_user_id,verification_ref)
      SELECT organization_id,user_id::uuid,'Prueba B' FROM companies WHERE id='${B}' ON CONFLICT DO NOTHING;
    INSERT INTO fiscal_company_grants(workspace_id,company_id,member_id,user_id,granted_by,can_approve)
      SELECT organization_id,id,'pc_m_contador','${staff.user.id}',user_id,true FROM companies WHERE id='${A}'
      AND NOT EXISTS(SELECT FROM fiscal_company_grants WHERE company_id='${A}' AND revoked_at IS NULL);
    SELECT set_config('request.jwt.claims','{"sub":"${other.user.id}","role":"authenticated"}',true);
    SELECT lc_set_enabled('${B}',true);
    INSERT INTO lc_links(company_id,org_id,rfc,cutoff,token_hash,source_paused)
      VALUES('${B}','${fixture.otherOrg}','${rfc}','2026-01-01',repeat('b',64),true) ON CONFLICT DO NOTHING;
    INSERT INTO erp27_pilot VALUES('${B}') ON CONFLICT DO NOTHING;
    DELETE FROM erp27_mcp_keys WHERE company_id IN ('${A}','${B}') AND assistant_name='QA contabilidad';
    COMMIT;`,
  );
  const primary = await keyFor(session.lp);
  const next = await keyFor(session.lp);
  const prepare = await keyFor(session.lp, "prepare");
  const operator = await keyFor(staff);
  const tenant = await keyFor(other, "read", B);
  const oauth = await keyFor(session.lp, "prepare");
  await edge.authorize(oauth.id);
  const access = await call("lc", "/rest/v1/rpc/mcp_erp", {
    token: session.lc.access_token,
    method: "POST",
    body: { p_org: org, p_accion: "crear", p_datos: { preparar: false, nombre: "QA contabilidad" } },
  });
  assert.equal(access.status, 200, access.data?.message);
  for (const k of keys) sql(k, "BEGIN;" + trigger + "COMMIT;");
  sql(
    "lp",
    `BEGIN;${marked}
    CREATE FUNCTION mcp60.source_id() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
    BEGIN
      IF session_user='supabase_admin' AND current_setting('mcp60.seed',true)='qa-local' THEN NEW.line_id:=NEW.source_id::text; END IF;
      RETURN NEW;
    END $$;
    CREATE FUNCTION mcp60.stamp() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
    BEGIN
      IF session_user='supabase_admin' AND current_setting('mcp60.seed',true)='qa-local' THEN
        IF tg_table_name='erp27_reviews' THEN
          SELECT count(*)+1 INTO NEW.id FROM public.erp27_reviews;
          NEW.reviewed_at:=NEW.period_date::timestamp AT TIME ZONE 'UTC';
        ELSE
          SELECT count(*)+1 INTO NEW.id FROM public.sat_checks;
        END IF;
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER mcp60_stamp BEFORE INSERT ON public.erp27_reviews FOR EACH ROW EXECUTE FUNCTION mcp60.stamp();
    CREATE TRIGGER mcp60_stamp BEFORE INSERT ON public.sat_checks FOR EACH ROW EXECUTE FUNCTION mcp60.stamp();
    CREATE TRIGGER mcp60_id BEFORE INSERT ON public.erp27_bank_origin FOR EACH ROW EXECUTE FUNCTION mcp60.source_id();
    COMMIT;`,
  );
  return {
    primary,
    next,
    prepare,
    operator,
    tenant,
    member: independent.member,
    oauth,
    lc: access.data,
    staff: staff.user.id,
    owner: session.lp.user.id,
  };
}
export function twin() {
  const company = B;
  return (
    account("other-cash", "102.01", "Banco B", "ACTIVO", { company }) +
    account("other-cost", "601.72", "Servicios B", "GASTOS", { company }) +
    journal(
      "B1",
      1,
      "2026-11-12",
      "Otra empresa",
      [
        ["other-cost", 98765],
        ["other-cash", -98765],
      ],
      { company, type: "EGRESO" },
    ) +
    doc(55, "B1", "F001", "2026-11-12", 98765, { company })
  );
}
export async function finish(grants) {
  await onlyLocal();
  reset();
  for (const k of keys) sql(k, local + "DROP SCHEMA mcp60 CASCADE; COMMIT;");
  sql(
    "lp",
    `BEGIN;${marked}
    DELETE FROM erp27_mcp_oauth_keys WHERE key_id='${grants.oauth.id}';
    DELETE FROM erp27_mcp_keys WHERE company_id IN ('${A}','${B}') AND assistant_name='QA contabilidad'; COMMIT;`,
  );
  const auth = await login("lc", "lc-admin");
  const res = await call("lc", "/rest/v1/rpc/mcp_erp", {
    method: "POST",
    token: auth.access_token,
    body: { p_org: org, p_accion: "revocar", p_datos: { id: grants.lc.id } },
  });
  assert.equal(res.status, 200);
}
