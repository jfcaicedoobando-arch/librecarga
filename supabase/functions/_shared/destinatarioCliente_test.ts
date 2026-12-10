import assert from "node:assert/strict";
import { createClient } from "npm:@supabase/supabase-js@2.119.2";
import { emailsPermitidosCliente } from "./destinatarioCliente.ts";

Deno.test("cartera elige el correo principal y excluye los contactos archivados y vacíos", async () => {
  const fetch = async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    assert.equal(url.searchParams.get("deleted_at"), "is.null");
    if (url.pathname.endsWith("/clientes")) {
      return Response.json({ email: " Principal@Example.test " });
    }
    assert.equal(url.searchParams.get("cliente_id"), "eq.cli");
    assert.equal(url.searchParams.get("order"), "created_at.asc,id.asc");
    const contactos = [
      { email: "archivado@example.test", deleted_at: "2026-10-01" },
      { email: "   ", deleted_at: null },
      { email: "activo@example.test", deleted_at: null },
    ];
    return Response.json(contactos.filter(c => c.deleted_at === null));
  };
  const client = createClient("http://127.0.0.1:1", "mock", {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { fetch },
  });
  assert.deepEqual([...await emailsPermitidosCliente(client, "cli")], ["principal@example.test", "activo@example.test"]);
});
