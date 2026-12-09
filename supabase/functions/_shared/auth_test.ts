/**
 * Deno tests para `_shared/auth.ts` (Sprint T2).
 * `checkAdminAccess` recibe el SupabaseClient como argumento, así que lo
 * mockeamos en memoria sin necesidad de red ni dotenv.
 *
 * Run: deno test supabase/functions/_shared/auth_test.ts --allow-env --allow-net
 */
// @ts-nocheck — Deno runtime, no TS lib en Node CI.
import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  authorizeOrgMembership,
  authorizeOrgRole,
  authorizePortalCliente,
  checkAdminAccess,
} from "./auth.ts";

interface QueryResult { data: unknown; error: null }

function makeClient(rows: Record<string, QueryResult>) {
  // Construye un cliente que devuelve la fila configurada según la tabla
  // y la cadena de filtros (sólo importa la tabla, los filtros se ignoran).
  return {
    from(table: string) {
      const res = rows[table] ?? { data: null, error: null };
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        limit: () => chain,
        maybeSingle: () => Promise.resolve(res),
      };
      return chain;
    },
  };
}

Deno.test("checkAdminAccess: super_admin global → isGlobalAdmin=true", async () => {
  const client = makeClient({
    user_roles: { data: { role: "super_admin" }, error: null },
    organization_members: { data: { organization_id: "org-1" }, error: null },
  });
  const r = await checkAdminAccess(client as never, "user-1");
  assertEquals(r.isGlobalAdmin, true);
  assertEquals(r.orgId, "org-1");
});

Deno.test("checkAdminAccess: admin de org → isGlobalAdmin=false, orgId set", async () => {
  const client = makeClient({
    user_roles: { data: null, error: null },
    organization_members: { data: { role: "admin", organization_id: "org-2" }, error: null },
  });
  const r = await checkAdminAccess(client as never, "user-2");
  assertEquals(r.isGlobalAdmin, false);
  assertEquals(r.orgId, "org-2");
});

Deno.test("checkAdminAccess: operador sin rol admin → orgId=null", async () => {
  const client = makeClient({
    user_roles: { data: null, error: null },
    organization_members: { data: null, error: null },
  });
  const r = await checkAdminAccess(client as never, "user-3");
  assertEquals(r.isGlobalAdmin, false);
  assertEquals(r.orgId, null);
});

Deno.test("checkAdminAccess: userId vacío → no es admin", async () => {
  const client = makeClient({
    user_roles: { data: null, error: null },
    organization_members: { data: null, error: null },
  });
  const r = await checkAdminAccess(client as never, "");
  assertEquals(r.isGlobalAdmin, false);
  assertEquals(r.orgId, null);
});

// ── authorizeOrgRole (Ola 4: rol efectivo por organización) ─────────────────

/**
 * Cliente que distingue las dos consultas a `user_roles` (super_admin vs.
 * fallback global) y la de `organization_members`.
 */
function makeOrgClient(opts: {
  superAdmin?: boolean;
  memberRole?: string | null;
  memberExists?: boolean;
  globalRole?: string | null;
}) {
  return {
    from(table: string) {
      let esSuperQuery = false;
      const chain = {
        select: () => chain,
        eq: (col: string, val: string) => {
          if (table === "user_roles" && col === "role" && val === "super_admin") esSuperQuery = true;
          return chain;
        },
        in: () => chain,
        limit: () => chain,
        maybeSingle: () => {
          if (table === "user_roles") {
            if (esSuperQuery) return Promise.resolve({ data: opts.superAdmin ? { role: "super_admin" } : null, error: null });
            return Promise.resolve({ data: opts.globalRole ? { role: opts.globalRole } : null, error: null });
          }
          if (opts.memberExists === false) return Promise.resolve({ data: null, error: null });
          return Promise.resolve({ data: { role: opts.memberRole ?? null }, error: null });
        },
      };
      return chain;
    },
  };
}

Deno.test("authorizeOrgRole: super_admin global → permitido", async () => {
  const ok = await authorizeOrgRole(makeOrgClient({ superAdmin: true }) as never, "u1", "org-1", ["admin"]);
  assertEquals(ok, true);
});

Deno.test("authorizeOrgRole: admin global demovido en la org → denegado", async () => {
  const ok = await authorizeOrgRole(
    makeOrgClient({ memberRole: "viewer", globalRole: "admin" }) as never,
    "u2", "org-1", ["admin", "contador"],
  );
  assertEquals(ok, false);
});

Deno.test("authorizeOrgRole: rol de org permitido → permitido", async () => {
  const ok = await authorizeOrgRole(
    makeOrgClient({ memberRole: "contador" }) as never,
    "u3", "org-1", ["admin", "contador"],
  );
  assertEquals(ok, true);
});

Deno.test("authorizeOrgRole: super_admin como rol de org se ignora y cae al rol global", async () => {
  const denegado = await authorizeOrgRole(
    makeOrgClient({ memberRole: "super_admin", globalRole: null }) as never,
    "u4", "org-1", ["admin"],
  );
  assertEquals(denegado, false);
  const permitido = await authorizeOrgRole(
    makeOrgClient({ memberRole: "super_admin", globalRole: "admin" }) as never,
    "u5", "org-1", ["admin"],
  );
  assertEquals(permitido, true);
});

Deno.test("authorizeOrgRole: sin membresía → denegado", async () => {
  const ok = await authorizeOrgRole(
    makeOrgClient({ memberExists: false, globalRole: "admin" }) as never,
    "u6", "org-1", ["admin"],
  );
  assertEquals(ok, false);
});

// ── Errores de BD → 503 (no 403 falso) y compatibilidad con mocks sin `error` ─

Deno.test("checkAdminAccess: error en BD propaga 503 en user_roles y organization_members", async () => {
  const errUserRoles = makeClient({
    user_roles: { data: null, error: { code: "57P01", message: "connection lost" } as never },
  });
  await assertRejects(
    () => checkAdminAccess(errUserRoles as never, "u-db-1"),
    Error,
    "503:No pudimos verificar tus permisos en este momento.",
  );

  const errOrgSuper = makeClient({
    user_roles: { data: { role: "super_admin" }, error: null },
    organization_members: { data: null, error: { code: "57P01", message: "db error" } as never },
  });
  await assertRejects(
    () => checkAdminAccess(errOrgSuper as never, "u-db-2", "org-target"),
    Error,
    "503:No pudimos verificar tus permisos en este momento.",
  );

  const errOrgMember = makeClient({
    user_roles: { data: null, error: null },
    organization_members: { data: null, error: { code: "57P01", message: "db error" } as never },
  });
  await assertRejects(
    () => checkAdminAccess(errOrgMember as never, "u-db-3"),
    Error,
    "503:No pudimos verificar tus permisos en este momento.",
  );
});

Deno.test("authorizeOrgMembership: error en BD propaga 503 y mocks sin `error` siguen funcionando", async () => {
  const errSuper = makeClient({
    user_roles: { data: null, error: { code: "08006" } as never },
  });
  await assertRejects(
    () => authorizeOrgMembership(errSuper as never, "u1", "org-1"),
    Error,
    "503:No pudimos verificar tus permisos en este momento.",
  );

  const errMember = makeClient({
    user_roles: { data: null, error: null },
    organization_members: { data: null, error: { code: "08006" } as never },
  });
  await assertRejects(
    () => authorizeOrgMembership(errMember as never, "u1", "org-1"),
    Error,
    "503:No pudimos verificar tus permisos en este momento.",
  );

  const mockSinError = makeClient({
    user_roles: { data: null } as unknown as QueryResult,
    organization_members: { data: { id: "m-1" } } as unknown as QueryResult,
  });
  assertEquals(await authorizeOrgMembership(mockSinError as never, "u1", "org-1"), true);
});

Deno.test("authorizeOrgRole: error en BD propaga 503 en user_roles, organization_members y fallback global", async () => {
  const errSuper = makeClient({
    user_roles: { data: null, error: { code: "57P01" } as never },
  });
  await assertRejects(
    () => authorizeOrgRole(errSuper as never, "u1", "org-1", ["admin"]),
    Error,
    "503:No pudimos verificar tus permisos en este momento.",
  );

  const errMember = makeClient({
    user_roles: { data: null, error: null },
    organization_members: { data: null, error: { code: "57P01" } as never },
  });
  await assertRejects(
    () => authorizeOrgRole(errMember as never, "u1", "org-1", ["admin"]),
    Error,
    "503:No pudimos verificar tus permisos en este momento.",
  );

  // Fallback global: member sin rol en org, luego user_roles falla en segunda consulta.
  const errGlobalClient = {
    from(table: string) {
      let esSuper = false;
      const chain = {
        select: () => chain,
        eq: (col: string, val: string) => {
          if (table === "user_roles" && col === "role" && val === "super_admin") esSuper = true;
          return chain;
        },
        in: () => chain,
        maybeSingle: () => {
          if (table === "user_roles" && esSuper) return Promise.resolve({ data: null, error: null });
          if (table === "organization_members") return Promise.resolve({ data: { role: null }, error: null });
          return Promise.resolve({ data: null, error: { code: "57P01" } });
        },
      };
      return chain;
    },
  };
  await assertRejects(
    () => authorizeOrgRole(errGlobalClient as never, "u1", "org-1", ["admin"]),
    Error,
    "503:No pudimos verificar tus permisos en este momento.",
  );

  const mockSinError = makeClient({
    user_roles: { data: null } as unknown as QueryResult,
    organization_members: { data: { role: "contador" } } as unknown as QueryResult,
  });
  assertEquals(await authorizeOrgRole(mockSinError as never, "u1", "org-1", ["contador"]), true);
});

Deno.test("authorizePortalCliente: error en BD propaga 503 y mocks sin `error` funcionan", async () => {
  assertEquals(await authorizePortalCliente(makeClient({}) as never, "u1", null, "org-1"), false);

  const errPortal = makeClient({
    client_users: { data: null, error: { code: "57P01" } as never },
  });
  await assertRejects(
    () => authorizePortalCliente(errPortal as never, "u1", "cli-1", "org-1"),
    Error,
    "503:No pudimos verificar tus permisos en este momento.",
  );

  const okSinError = makeClient({
    client_users: { data: { id: "cu-1" } } as unknown as QueryResult,
  });
  assertEquals(await authorizePortalCliente(okSinError as never, "u1", "cli-1", "org-1"), true);
});
