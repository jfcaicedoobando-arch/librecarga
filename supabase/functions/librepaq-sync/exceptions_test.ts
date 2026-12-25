import { strict as assert } from "node:assert";
import { customerAccess } from "./access.ts";
import { exceptionRequest, type ExceptionInput } from "./exceptions.ts";
import { type SupabaseClient, SyncError } from "./client.ts";

const org = "20000000-0000-4000-8000-000000000001";
const actor = "20000000-0000-4000-8000-000000000002";
const id = "20000000-0000-4000-8000-000000000003";
const owner = "20000000-0000-4000-8000-000000000004";

function fixture(role = "contador", admin = false, error?: string) {
  const calls: { name: string; args: unknown }[] = [];
  const db = {
    rpc(name: string, args?: unknown) {
      if (name === "org_scope") return { data: org, error: null };
      calls.push({ name, args });
      return { data: { ok: true }, error: error ? { message: error } : null };
    },
    from(table: string) {
      const filters: Record<string, string> = {};
      return {
        select() { return this; },
        eq(key: string, value: string) {
          filters[key] = value;
          return this;
        },
        maybeSingle() {
          assert.equal(filters.user_id, actor);
          if (table === "user_roles") {
            assert.equal(filters.role, "super_admin");
            return { data: admin ? { role: "super_admin" } : null };
          }
          assert.equal(table, "organization_members");
          assert.equal(filters.organization_id, org);
          return { data: { role } };
        },
      };
    },
  } as unknown as SupabaseClient;
  return { db, calls };
}

Deno.test("las tres RPC conservan la empresa y el actor de sesión sin aceptar identidades del cuerpo", async () => {
  const { db, calls } = fixture();
  const scope = { org, actor: owner, p_actor: owner, userId: owner, p_org: owner, id };
  const criteria = { area: "ventas", stage: "verify", status: "blocked", owner, page: 2 };
  const list = await exceptionRequest(db, actor, { ...scope, ...criteria, action: "exceptions", search: "  REF  " });
  assert.deepEqual(list, { ok: true });
  await exceptionRequest(db, actor, { ...scope, action: "exception-history" });
  await exceptionRequest(db, actor, { ...scope, action: "exception-action", revision: 4, owner, operation: "assign" });
  assert.deepEqual(calls, [
    {
      name: "lp_exceptions",
      args: { p_actor: actor, p_org: org, p_query: { ...criteria, search: "REF", eventId: id } },
    },
    { name: "lp_exception_history", args: { p_actor: actor, p_org: org, p_event: id, p_page: 0 } },
    {
      name: "lp_exception_action",
      args: { p_actor: actor, p_org: org, p_event: id, p_revision: 4, p_owner: owner, p_action: "assign" },
    },
  ]);
  for (const operation of ["take", "unassign", "work", "verify", "reopen"]) {
    await exceptionRequest(db, actor, { ...scope, action: "exception-action", revision: 5, operation });
    assert.deepEqual(calls.at(-1)?.args, {
      p_actor: actor, p_org: org, p_event: id, p_revision: 5, p_owner: null, p_action: operation,
    });
  }
});

Deno.test("los filtros malformados, revisiones inválidas y cierres manuales se descartan antes de las RPC", async () => {
  const { db, calls } = fixture();
  const invalid = async (input: ExceptionInput) => {
    await assert.rejects(exceptionRequest(db, actor, input), { status: 422 });
  };
  for (const filter of [
    { page: -1 }, { page: 0.5 }, { page: 100001 }, { page: NaN }, { area: "ventas " }, { status: "blocked%" },
    { stage: "a".repeat(25) }, { search: "a".repeat(101) }, { owner: "no-es-id" }, { id: "otro" },
  ]) await invalid({ org, action: "exceptions", ...filter });
  await invalid({ org, action: "exception-history" });
  for (const change of [
    { revision: -1 }, { revision: 0.5 }, { revision: Infinity }, { revision: 2147483648 }, { revision: undefined },
    { operation: "resolve" }, { operation: "approve" }, { operation: "retry" }, { operation: "assign" },
    { operation: "assign", owner: "mine" }, { owner }, { id: "otro" }, { action: "desconocida" },
  ]) await invalid({ org, action: "exception-action", id, operation: "work", revision: 3, ...change });
  assert.equal(calls.length, 0);
});

Deno.test("conflictos, cierre y permisos son distinguibles sin propagar errores internos", async () => {
  for (const [code, status] of Object.entries({
    LC_EXCEPTION_STALE: 409,
    LC_EXCEPTION_CLOSED: 409,
    LC_EXCEPTION_INVALID: 422,
    LC_EXCEPTION_OWNER: 422,
    LC_FORBIDDEN: 403,
    DIAGNOSTICO_PRIVADO: 503,
  })) {
    const { db } = fixture("contador", false, code);
    await assert.rejects(
      exceptionRequest(db, actor, { org, action: "exception-action", id, revision: 1, operation: "take" }),
      (error: unknown) => error instanceof SyncError && error.status === status && !error.message.includes(code),
    );
  }
});

Deno.test("solo el cliente gestiona y la consulta operativa queda limitada a la RPC de sus asignaciones", async () => {
  for (const role of ["admin", "admin_org", "contador", "auxiliar_contable", "broker", "super_admin"]) {
    const { db } = fixture(role);
    for (const action of ["exceptions", "exception-history", "exception-action"]) {
      if (["admin", "admin_org", "contador"].includes(role)) {
        assert.equal(await customerAccess(db, db, actor, org, action), role !== "contador");
      } else await assert.rejects(customerAccess(db, db, actor, org, action), { status: 403 });
      const platform = fixture(role, true);
      await assert.rejects(customerAccess(platform.db, platform.db, actor, org, action), { status: 403 });
      await assert.rejects(customerAccess(db, db, actor, owner, action), { status: 403 });
    }
  }
  for (const role of ["gerente_operaciones", "coordinador_logistico", "operador"]) {
    const { db } = fixture(role);
    for (const action of ["exceptions", "exception-action"]) {
      assert.equal(await customerAccess(db, db, actor, org, action), false);
    }
    for (const action of ["exception-history", "status", "detail", "retry", "sync", "seed"]) {
      await assert.rejects(customerAccess(db, db, actor, org, action), { status: 403 });
    }
  }
});
