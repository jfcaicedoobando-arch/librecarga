import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sql } from "../local-docker.mjs";
import { email, fixture } from "../local-fixtures.mjs";

// El panel cerrado de Integraciones también consulta el permiso anual.
// Sólo los dos contadores de estos recorridos locales necesitan verlo.
export async function withExerciseReader(role, test) {
  assert.match(role, /^(lp-contador|wf-ct-[a-f0-9]{8})$/);
  const company = role === "lp-contador" ? fixture.company : "pc_wf_" + role.slice(-8);
  const ref = randomUUID();
  sql("lp", `BEGIN;
    DO $lab$
    DECLARE c companies; m workspace_members;
    BEGIN
      SELECT * INTO STRICT c FROM companies WHERE id='${company}' AND current_year=2026;
      SELECT * INTO STRICT m FROM workspace_members WHERE workspace_id=c.organization_id
        AND email='${email(role)}' AND role='CONTADOR' AND status='ACTIVO';
      INSERT INTO erp27_pilot(company_id) VALUES(c.id);
      INSERT INTO fiscal_firms(workspace_id,owner_user_id,verification_ref)
        VALUES(c.organization_id,c.user_id,'${ref}');
      INSERT INTO fiscal_company_grants(id,workspace_id,company_id,member_id,user_id,granted_by,can_approve)
        VALUES('${ref}',c.organization_id,c.id,m.id,m.user_id,c.user_id,false);
      INSERT INTO rebuild_access(company_id,fiscal_year,actor,permission)
        VALUES(c.id,2026,m.user_id::uuid,'read');
    END $lab$;
    COMMIT;`);
  try {
    await test();
  } finally {
    sql("lp", `BEGIN;
      DELETE FROM rebuild_access a USING fiscal_company_grants g WHERE g.id='${ref}'
        AND a.company_id=g.company_id AND a.actor=g.user_id::uuid AND a.fiscal_year=2026 AND a.permission='read';
      DELETE FROM erp27_pilot p USING fiscal_company_grants g WHERE g.id='${ref}' AND p.company_id=g.company_id;
      DELETE FROM fiscal_company_grants WHERE id='${ref}';
      DELETE FROM fiscal_firms WHERE verification_ref='${ref}';
      COMMIT;`);
  }
}
