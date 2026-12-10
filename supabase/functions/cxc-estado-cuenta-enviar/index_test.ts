/**
 * Ronda YAGNI · defecto 9 — el estado de cuenta sólo lo envían roles de
 * cobranza/fiscal (`ROLES_COBRANZA_FISCAL`), no cualquier miembro de la org.
 *
 * Run: deno test --no-check --allow-read --allow-net supabase/functions/cxc-estado-cuenta-enviar/index_test.ts
 */
// @ts-nocheck — Deno runtime.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createClient } from "npm:@supabase/supabase-js@2.119.2";
import { messageIdEstadoCuenta, sendEstadoCuenta } from "./envio.ts";
import { authorizeOrgRole, ROLES_COBRANZA_FISCAL } from "../_shared/auth.ts";

const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));

function makeClient(rows: Record<string, { data: unknown; error: null }>) {
  return {
    from(table: string) {
      const res = rows[table] ?? { data: null, error: null };
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        maybeSingle: () => Promise.resolve(res),
      };
      return chain;
    },
  };
}

Deno.test("defecto 9: la autorización usa rol exacto de cobranza, no membresía", () => {
  assertStringIncludes(src, "ROLES_COBRANZA_FISCAL");
  assert(!src.includes("!!member.data || !!admin.data"), "quedó la autorización por mera membresía");
});

Deno.test("defecto 9: operador y viewer no pasan la autorización", async () => {
  for (const rol of ["operador", "viewer"]) {
    const client = makeClient({
      user_roles: { data: null, error: null },
      organization_members: { data: { role: rol }, error: null },
    });
    assertEquals(
      await authorizeOrgRole(client as never, "u1", "org-1", ROLES_COBRANZA_FISCAL),
      false,
      `${rol} no debe poder enviar cobranza`,
    );
  }
});

Deno.test("defecto 9: ejecutivo_cobranza y contador sí pasan", async () => {
  for (const rol of ["ejecutivo_cobranza", "contador"]) {
    const client = makeClient({
      user_roles: { data: null, error: null },
      organization_members: { data: { role: rol }, error: null },
    });
    assertEquals(
      await authorizeOrgRole(client as never, "u1", "org-1", ROLES_COBRANZA_FISCAL),
      true,
      `${rol} debe poder enviar cobranza`,
    );
  }
});

Deno.test("defecto 9: un miembro de otra organización no pasa", async () => {
  const client = makeClient({
    user_roles: { data: null, error: null },
    organization_members: { data: null, error: null },
  });
  assertEquals(await authorizeOrgRole(client as never, "u1", "org-2", ROLES_COBRANZA_FISCAL), false);
});

Deno.test("el envío corregido llega al transportador y reintentar la misma intención confirma la entrega anterior", async () => {
  const entregas = new Map<string, unknown>();
  const fetch = async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    assertEquals(url.searchParams.get("status"), "eq.sent");
    const id = url.searchParams.get("message_id")!.slice(3);
    return Response.json(entregas.has(id) ? [{ status: "sent" }] : []);
  };
  const client = createClient("http://127.0.0.1:1", "mock", {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { fetch },
  });
  // La pasarela de entrega deduplica operaciones simultáneas por su clave.
  const enviar = async (_admin, args) => {
    entregas.set(args.idempotencyKey, args.templateData);
    return { ok: true, suprimido: false };
  };
  const cliente_id = "11111111-1111-4111-8111-111111111111";
  const correo = "cliente@example.test";
  const anterior = { saldo: 100, mensaje: "original" };
  const actual = { saldo: 60, mensaje: "corregido" };
  const id = async (solicitud_id, contenido) => await messageIdEstadoCuenta({ cliente_id, solicitud_id }, correo, contenido);
  const primero = await id("intento1", anterior);
  await Promise.all([1, 2].map(() => sendEstadoCuenta(client, correo, anterior, primero, enviar)));
  assertEquals(await id("intento1", actual), primero);
  assertEquals(await sendEstadoCuenta(client, correo, actual, primero, enviar), "ya_enviado");
  assertEquals([...entregas.values()], [anterior]);
  assertEquals(await sendEstadoCuenta(client, correo, actual, await id("intento2", actual), enviar), "enviado");
  assertEquals([...entregas.values()], [anterior, actual]);
  assert((await id(undefined, anterior)) !== (await id(undefined, actual)));
});
