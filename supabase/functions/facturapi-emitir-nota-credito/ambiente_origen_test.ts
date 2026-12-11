import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { preloadNcContext, type SupabaseLike } from "./data.ts";

function datos(ambiente: string | null) {
  const consultas: string[] = [];
  const tablas: Record<string, unknown> = {
    factura_notas_credito: { id: "nc", factura_id: "f", organization_id: "org", estado: "Borrador", facturapi_id: null },
    facturas: { id: "f", organization_id: "org", ambiente, cliente_id: "c", uuid_fiscal: "folio", evaluacion_fiscal: null },
    clientes: { id: "c", nombre: "Cliente de prueba" },
  };
  const db = {
    from(table: string) {
      consultas.push(table);
      const consulta = {
        select: () => consulta, eq: () => consulta, is: () => consulta,
        not: () => consulta, order: () => consulta, limit: () => consulta,
        maybeSingle: () => Promise.resolve({ data: tablas[table] ?? null, error: null }),
      };
      return consulta;
    },
  };
  return { db: db as unknown as SupabaseLike, consultas };
}

for (const ambiente of ["live", "sandbox"]) {
  Deno.test(`F116-010 NC histórica conserva la credencial de origen ${ambiente}`, async () => {
    const { db } = datos(ambiente);
    const pre = await preloadNcContext(db, "nc");
    assert(pre.ok);
    assertEquals(pre.ambiente, ambiente);
    assertEquals(pre.origen, null);
  });
}

Deno.test("F116-010 NC sin ambiente comprobable corta antes del cliente y de la emisión", async () => {
  for (const ambiente of [null, "otro"]) {
    const { db, consultas } = datos(ambiente);
    const pre = await preloadNcContext(db, "nc");
    assert(!pre.ok);
    assertEquals(pre.status, 409);
    assertEquals(consultas, ["factura_notas_credito", "facturas"]);
  }
});
