/** Regresiones Lote 2: upsert de roles, rollback en altas y guardas de broker. */
import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleCreate } from "./createHandler.ts";
import { handleInvite } from "./inviteHandler.ts";
import { handleInviteBroker } from "./brokerHandlers.ts";
import { handleInviteAgente } from "./agenteHandlers.ts";
import { handleInviteClient } from "./clientHandlers.ts";
import type { AdminAccess, HandlerCtx } from "./types.ts";

const ORG_ID = "33333333-3333-4333-8333-333333333333";
const CALLER_ID = "11111111-1111-4111-8111-111111111111";
const NEW_USER_ID = "22222222-2222-4222-8222-222222222222";
const ENTIDAD_ID = "44444444-4444-4444-8444-444444444444";
const ORG_ADMIN: AdminAccess = { isGlobalAdmin: false, orgId: ORG_ID };
const CORS = { "Access-Control-Allow-Origin": "https://librecarga.com", Vary: "Origin" };

interface MockOpts {
  existingRole?: { id: string; role: string } | null;
  upsertRoleErr?: { message: string } | null;
  brokerInsertErr?: { message: string } | null;
}

interface SelectChain {
  eq: () => SelectChain;
  is: () => SelectChain;
  ilike: () => SelectChain;
  limit: () => Promise<{ data: unknown[]; error: null }>;
  maybeSingle: () => Promise<{ data: unknown; error: null }>;
}

function makeFixture(body: Record<string, unknown>, opts: MockOpts = {}) {
  const deletedUsers: string[] = [];
  const upserts: Array<{ table: string; row: unknown; conflict?: string }> = [];
  const emptyList: { data: unknown[]; error: null } = { data: [], error: null };
  const client = {
    auth: {
      admin: {
        createUser: async () => ({ data: { user: { id: NEW_USER_ID, email: "u@test.mx" } }, error: null }),
        inviteUserByEmail: async () => ({ data: { user: { id: NEW_USER_ID, email: "u@test.mx" } }, error: null }),
        listUsers: async () => ({ data: { users: [] as Array<{ email?: string }> }, error: null }),
        deleteUser: async (id: string) => {
          deletedUsers.push(id);
          return { data: null, error: null };
        },
      },
    },
    rpc: async () => ({ data: { ok: true }, error: null }),
    from(table: string) {
      return {
        select(): SelectChain {
          const chain: SelectChain = {
            eq: () => chain,
            is: () => chain,
            ilike: () => chain,
            limit: async () => emptyList,
            maybeSingle: async () => {
              if (table === "user_roles") return { data: opts.existingRole ?? null, error: null };
              if (table === "costeo_agentes" || table === "clientes") {
                return { data: { id: ENTIDAD_ID, organization_id: ORG_ID }, error: null };
              }
              return { data: null, error: null };
            },
          };
          return chain;
        },
        upsert: async (row: unknown, options?: { onConflict?: string }) => {
          upserts.push({ table, row, conflict: options?.onConflict });
          if (table === "user_roles") return { error: opts.upsertRoleErr ?? null };
          return { error: null };
        },
        insert: () => ({
          select: () => ({
            single: async () => ({
              data: opts.brokerInsertErr ? null : { id: "broker-1" },
              error: opts.brokerInsertErr ?? null,
            }),
          }),
          then: (resolve: (v: { error: null }) => unknown) => Promise.resolve({ error: null }).then(resolve),
        }),
      };
    },
  };
  const ctx: HandlerCtx = {
    req: new Request("http://localhost", { method: "POST", headers: { origin: "https://librecarga.com" } }),
    cors: CORS,
    log: { finish: () => {} },
    callerId: CALLER_ID,
    adminClient: client as unknown as HandlerCtx["adminClient"],
    body,
  };
  return { ctx, deletedUsers, upserts };
}

Deno.test("createHandler: fallo en user_roles.upsert revierte usuario auth y devuelve 500", async () => {
  const f = makeFixture(
    { email: "nuevo@test.mx", password: "PasswordSegura123", role: "operador" },
    { upsertRoleErr: { message: "boom" } },
  );
  const res = await handleCreate(f.ctx, ORG_ADMIN);
  assertEquals(res.status, 500);
  assertEquals(f.upserts[0], { table: "user_roles", row: { user_id: NEW_USER_ID, role: "operador" }, conflict: "user_id" });
  assertEquals(f.deletedUsers, [NEW_USER_ID]);
  assertStringIncludes((await res.json()).error, "LC_USUARIO_ROL_FALLIDO");
});

Deno.test("inviteHandler: fallo en user_roles.upsert revierte usuario auth y devuelve 500", async () => {
  const f = makeFixture(
    { email: "inv@test.mx", role: "contador" },
    { upsertRoleErr: { message: "boom" } },
  );
  const res = await handleInvite(f.ctx, ORG_ADMIN);
  assertEquals(res.status, 500);
  assertEquals(f.upserts[0], { table: "user_roles", row: { user_id: NEW_USER_ID, role: "contador" }, conflict: "user_id" });
  assertEquals(f.deletedUsers, [NEW_USER_ID]);
});

Deno.test("brokerHandlers: rollback auth.admin.deleteUser si falla INSERT en crm_brokers (isNew)", async () => {
  const f = makeFixture(
    { email: "broker@test.mx", nombre: "Ana", comision_pct: 10, organization_id: ORG_ID },
    { existingRole: null, brokerInsertErr: { message: "insert fail" } },
  );
  const res = await handleInviteBroker(f.ctx, ORG_ADMIN);
  assertEquals(res.status, 500);
  assertEquals(f.deletedUsers, [NEW_USER_ID]);
});

Deno.test("brokerHandlers: rechaza con LC_BROKER_CUENTA_NO_REINVITABLE si user_roles tiene otro rol", async () => {
  const f = makeFixture(
    { email: "broker2@test.mx", nombre: "Luis", comision_pct: 5, organization_id: ORG_ID },
    { existingRole: { id: "r-1", role: "operador" } },
  );
  const res = await handleInviteBroker(f.ctx, ORG_ADMIN);
  assertEquals(res.status, 409);
  assertStringIncludes((await res.json()).error, "LC_BROKER_CUENTA_NO_REINVITABLE");
  assertEquals(f.deletedUsers, [NEW_USER_ID]);
});

Deno.test("agenteHandlers: fallo en ensureAgenteRole devuelve 500 en lugar de 200", async () => {
  const f = makeFixture(
    { email: "ag@test.mx", agente_id: ENTIDAD_ID, organization_id: ORG_ID },
    { upsertRoleErr: { message: "role err" } },
  );
  const res = await handleInviteAgente(f.ctx, ORG_ADMIN);
  assertEquals(res.status, 500);
  assertStringIncludes((await res.json()).error, "LC_USUARIO_ROL_FALLIDO");
});

Deno.test("clientHandlers: fallo en ensureClienteRole devuelve 500 en lugar de 200", async () => {
  const f = makeFixture(
    { email: "cl@test.mx", cliente_id: ENTIDAD_ID, organization_id: ORG_ID },
    { upsertRoleErr: { message: "role err" } },
  );
  const res = await handleInviteClient(f.ctx, ORG_ADMIN);
  assertEquals(res.status, 500);
  assertStringIncludes((await res.json()).error, "LC_USUARIO_ROL_FALLIDO");
});
