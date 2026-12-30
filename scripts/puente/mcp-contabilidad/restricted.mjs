import { user } from "../local-fixtures.mjs";
import { sql } from "../local-docker.mjs";
import { rfc, uid } from "./fixtures.mjs";

export const limitedCompany = "qa_historical";
export async function legacy(approver) {
  const owner = await user("lp", "lp-owner-d");
  const member = await user("lp", "lp-legacy");
  return {
    member,
    sql: `
    INSERT INTO organizations(id,name,owner_user_id) VALUES('qa-d','Equipo histórico','${owner}') ON CONFLICT DO NOTHING;
    INSERT INTO companies(id,user_id,organization_id,name,rfc,regimen_fiscal,codigo_postal)
      VALUES('${limitedCompany}','${owner}','qa-d','Histórica D','${rfc}','601','64000') ON CONFLICT DO NOTHING;
    INSERT INTO workspace_members(id,workspace_id,user_id,email,role,status,invited_by,access_scope)
      SELECT 'qa-limited','qa-d',id::text,email,'CONTADOR','ACTIVO','${owner}','ALL_COMPANIES'
      FROM auth.users WHERE id='${member}' ON CONFLICT DO NOTHING;
    INSERT INTO fiscal_staff_accreditations(workspace_id,user_id,approved_by,approved_at,reason)
      VALUES('qa-d','${member}','${approver}',now(),'Control con facultad histórica') ON CONFLICT DO NOTHING;
    SELECT set_config('request.jwt.claims','{"sub":"${owner}","role":"authenticated"}',true);
    SELECT lc_set_enabled('${limitedCompany}',true);
    INSERT INTO lc_links(company_id,org_id,rfc,cutoff,token_hash,source_paused)
      VALUES('${limitedCompany}','${uid(5999)}','${rfc}','2026-01-01',repeat('d',64),true) ON CONFLICT DO NOTHING;
    INSERT INTO erp27_pilot VALUES('${limitedCompany}') ON CONFLICT DO NOTHING;
    DELETE FROM erp27_mcp_keys WHERE company_id='${limitedCompany}' AND assistant_name='QA contabilidad';`,
  };
}
// Emitir después de la restauración de membresías. La versión de acceso física
// cambia incluso cuando una membresía se recupera con los mismos datos.
export function limitedKey(member) {
  return sql(
    "lp",
    `BEGIN;
    DO $$ BEGIN IF current_setting('cron.launch_active_jobs')<>'off' OR to_regnamespace('mcp60') IS NULL
      THEN RAISE EXCEPTION 'Sin laboratorio'; END IF; END $$;
    SET LOCAL mcp60.seed='qa-local';
    SET LOCAL request.jwt.claims='{"sub":"${member}","role":"authenticated"}';
    SELECT public.erp27_mcp_connections('${limitedCompany}','issue',NULL,'read','QA contabilidad')->>'secret';COMMIT;`,
  );
}
