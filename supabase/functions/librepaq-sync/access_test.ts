import { strict as assert } from "node:assert";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";
import { customerAccess, isPlatformAdmin } from "./access.ts";

function client(global: string, orgRole: string | null, error = false): SupabaseClient {
  return {
    rpc(name: string) {
      assert.equal(name, "org_scope");
      return { data: "org1" };
    },
    from(table: string) {
      const record = table === "user_roles" ? { role: global } : { role: orgRole };
      const filter: Record<string, string> = {};
      return {
        select() { return this; },
        eq(k: string, v: string) {
          filter[k] = v;
          return this;
        },
        maybeSingle() {
          assert.equal(filter.user_id, "user1");
          if (table === "user_roles") {
            assert.equal(filter.role, "super_admin");
            return { data: global === filter.role ? record : null, error };
          }
          assert.equal(table, "organization_members");
          assert.equal(filter.organization_id, "org1");
          return { data: orgRole ? record : null };
        },
      };
    },
  } as unknown as SupabaseClient;
}

Deno.test("el superadmin, incluso con membresía, no opera ni lee la contabilidad del cliente", async () => {
  const db = client("super_admin", "admin_org");
  assert.equal(await isPlatformAdmin(db, "user1"), true);
  for (const action of [
    "seed", "connect", "revoke", "pause", "resume", "sync", "retry", "catalogs", "reconciliation", "detail", "status",
  ]) {
    await assert.rejects(customerAccess(db, db, "user1", "org1", action), { status: 403 });
  }
});

Deno.test("los roles de la organización no cruzan empresa ni escalan a plataforma", async () => {
  for (const role of ["admin_org", "admin", "contador", "auxiliar_contable", "super_admin", null]) {
    const db = client("admin", role);
    assert.equal(await isPlatformAdmin(db, "user1"), false);
    await assert.rejects(customerAccess(db, db, "user1", "org2", "status"), { status: 403 });
    if (role === "admin_org" || role === "admin") {
      assert.equal(await customerAccess(db, db, "user1", "org1", "connect"), true);
      continue;
    }
    await assert.rejects(customerAccess(db, db, "user1", "org1", "connect"), { status: 403 });
    if (role === "contador") assert.equal(await customerAccess(db, db, "user1", "org1", "status"), false);
    else await assert.rejects(customerAccess(db, db, "user1", "org1", "status"), { status: 403 });
  }
  const unavailable = client("admin", "admin_org", true);
  await assert.rejects(customerAccess(unavailable, unavailable, "user1", "org1", "status"), { status: 503 });
});
