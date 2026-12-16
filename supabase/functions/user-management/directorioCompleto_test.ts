import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import { handleList, listarTodosLosUsuarios, listarUsuariosPorOrganizacion } from "./listHandler.ts";
import { miembrosDirectorio } from "./miembrosDirectorio.ts";
import type { HandlerCtx } from "./types.ts";

function simular(n: number, fallaAuth = false, fallaMembresias = false) {
  const filas = Array.from({ length: n }, (_, i) => ({ user_id: "u" + i }));
  const usuario = (id: string) => ({
    id, email: id + "@example.invalid", created_at: "2026-10-01T00:00:00Z",
    user_metadata: { full_name: id === "u0" ? "Alicia" : { dato: "desconocido" } },
  });
  const adminClient = {
    from: () => ({
      select() { return this; },
      eq() { return this; },
      order() { return this; },
      range: (desde: number, hasta: number) => Promise.resolve({
        error: fallaMembresias && desde > 0 ? { message: "No disponible" } : null,
        data: filas.slice(desde, hasta + 1),
      }),
    }),
    auth: { admin: {
      listUsers: () => Promise.resolve({ data: { users: filas.map((fila) => usuario(fila.user_id)) }, error: null }),
      getUserById: (id: string) => Promise.resolve(id === "u1" && fallaAuth
        ? { data: { user: null }, error: { status: 503, message: "Fallo interno sin exponer" } }
        : { data: { user: usuario(id) }, error: null }),
    } },
  } as unknown as SupabaseClient;
  return adminClient;
}

Deno.test("TR116-002: un fallo parcial de Auth devuelve 503 seguro y un nuevo intento devuelve toda la lista", async () => {
  const ctx = { log: { finish: () => {} }, callerId: "local", adminClient: simular(2, true), cors: {} } as unknown as HandlerCtx;
  const admin = { isGlobalAdmin: false, orgId: "org-1" };
  const fallo = await handleList(ctx, admin);
  assertEquals(fallo.status, 503);
  const body = await fallo.text();
  assertEquals(body.includes("example.invalid"), false);
  assertEquals(body.includes("interno"), false);
  const ok = await handleList({ ...ctx, adminClient: simular(2) }, admin);
  assertEquals(ok.status, 200);
  assertEquals((await ok.json()).length, 2);
});

Deno.test("TR116-005: lee las membresías posteriores a la fila 10000", async () => {
  const ids = await miembrosDirectorio(simular(10001), "org-1");
  assertEquals(ids.size, 10001);
  assertEquals(ids.has("u10000"), true);
});

Deno.test("TR116-005: una segunda página fallida invalida el conjunto", async () => {
  await assertRejects(() => miembrosDirectorio(simular(1001, false, true), "org-1"));
});

Deno.test("Los nombres de Auth no textuales no rompen el directorio global ni el de empresa", async () => {
  const client = simular(2);
  for (const filas of [await listarTodosLosUsuarios(client), await listarUsuariosPorOrganizacion(client, "org-1")]) {
    assertEquals(filas.map((u) => [u.id, u.full_name, u.email]), [
      ["u0", "Alicia", "u0@example.invalid"], ["u1", null, "u1@example.invalid"],
    ]);
  }
});
