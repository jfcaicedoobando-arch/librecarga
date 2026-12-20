import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buscarUsuarioPorCorreo } from "./authUserLookup.ts";
import { validarReinvitacionPortal, LC_CUENTA_NO_REINVITABLE } from "./reinvitacion.ts";
import { handleInviteBroker } from "./brokerHandlers.ts";

function clientFor(opts: { email?: string; role?: string; lookupError?: boolean; roleError?: boolean }) {
  let invites = 0;
  let writes = 0;
  const client = {
    auth: { admin: {
      listUsers: () => Promise.resolve(opts.lookupError
        ? { data: null, error: new Error("lookup failed") }
        : { data: { users: opts.email ? [{ id: "existing-user", email: opts.email }] : [] }, error: null }),
      inviteUserByEmail: () => { invites++; throw new Error("Must not send email"); },
    } },
    from(table: string) {
      const data = table === "user_roles" ? [{ role: opts.role ?? "broker" }] : table === "crm_brokers" ? null : [];
      const error = opts.roleError && table === "user_roles" ? new Error("role lookup failed") : null;
      const chain = {
        select: () => chain, eq: () => chain, ilike: () => chain, limit: () => chain,
        maybeSingle: () => Promise.resolve({ data, error }),
        then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data, error }).then(resolve),
        insert: () => { writes++; throw new Error("Must not write"); },
        update: () => { writes++; throw new Error("Must not write"); },
      };
      return chain;
    },
  };
  return { client: client as never, counts: () => ({ invites, writes }) };
}

Deno.test("correo existente: coincidencia exacta sin distinguir mayúsculas", async () => {
  const { client } = clientFor({ email: "Existing@Example.test" });
  assertEquals((await buscarUsuarioPorCorreo(client, " existing@example.test "))?.id, "existing-user");
  assertEquals(await buscarUsuarioPorCorreo(client, "other@example.test"), null);
});

Deno.test("búsqueda paginada encuentra cuenta fuera de la primera página", async () => {
  const pages: number[] = [];
  const client = { auth: { admin: { listUsers: ({ page, perPage }: { page: number; perPage: number }) => {
    pages.push(page);
    return Promise.resolve({ error: null, data: { users: page === 1
      ? Array.from({ length: perPage }, (_, i) => ({ id: String(i), email: `u${i}@example.test` }))
      : [{ id: "target", email: "target@example.test" }] } });
  } } } };
  assertEquals((await buscarUsuarioPorCorreo(client as never, "target@example.test"))?.id, "target");
  assertEquals(pages, [1, 2]);
});

Deno.test("búsqueda incompleta nunca significa cuenta nueva", async () => {
  const { client } = clientFor({ lookupError: true });
  await assertRejects(() => buscarUsuarioPorCorreo(client, "existing@example.test"), Error, "lookup failed");
});

Deno.test("reinvitación de portal conserva bloqueo de cuenta interna", async () => {
  const { client } = clientFor({ email: "staff@example.test", role: "admin_org" });
  assertEquals(await validarReinvitacionPortal(client, "staff@example.test", "org", "cliente"), LC_CUENTA_NO_REINVITABLE);
});

Deno.test("reinvitación de portal rechaza cuenta sin roles o de otro portal", async () => {
  const sinRol = clientFor({ email: "portal@example.test", role: "agente_carga" });
  assertEquals(await validarReinvitacionPortal(sinRol.client, "portal@example.test", "org", "cliente"), LC_CUENTA_NO_REINVITABLE);
  assertEquals(await validarReinvitacionPortal(sinRol.client, "portal@example.test", "org", "agente_carga"), LC_CUENTA_NO_REINVITABLE);
});

for (const opts of [
  { email: "staff@example.test", role: "admin_org" },
  { email: "staff@example.test", lookupError: true },
  { email: "staff@example.test", roleError: true },
]) {
  Deno.test(`broker no invita ni cambia roles si la cuenta está bloqueada o falla la consulta: ${JSON.stringify(opts)}`, async () => {
    const { client, counts } = clientFor(opts);
    const org = "00000000-0000-0000-0000-000000000001";
    const run = () => handleInviteBroker({
      req: new Request("https://example.test"), cors: {}, log: { finish: () => {} },
      callerId: "caller", adminClient: client,
      body: { email: opts.email, nombre: "Prueba", comision_pct: 15, organization_id: org },
    }, { isGlobalAdmin: false, orgId: org });
    if (opts.lookupError || opts.roleError) await assertRejects(run);
    else assertEquals((await run()).status, 409);
    assertEquals(counts(), { invites: 0, writes: 0 });
  });
}