import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const leer = (ruta: string) => readFileSync(ruta, "utf8");
it("COM-H12 documenta el borrador, el respaldo manual y el inicio de operaciones al confirmar", () => {
  const guia = leer("docs/flujo-aceptacion-cotizacion.md");
  expect(guia).toContain("Si no se generó, un usuario autorizado puede crearlo");
  expect(guia).toMatch(/Al confirmar el embarque.*En operación/);
  expect(guia).toContain("borrador conserva el estado **Aceptada**");
  expect(leer("supabase/tests/cotizacion_aceptada_hasta_confirmar.sql")).toMatch(/borrador/i);
});
it("COM-H13 registra la fecha de carga respaldada por las tres funciones forward", () => {
  const revision = leer("docs/revision-vigencia-carga-pricing.md");
  const migraciones = [leer("drizzle/migrations/0115_correcciones_auditoria_negocio.sql"), leer("drizzle/migrations/0123_correcciones_auditoria_integral.sql")];
  for (const nombre of ["crm_aplicar_tarifa_tarifario", "crm_vincular_cotizacion_cliente_pricing", "revalidar_tarifa_cotizacion"]) {
    expect(revision.split("\n").find(linea => linea.startsWith("|") && linea.includes(nombre))).toMatch(/Corregida en Drizzle/);
    expect(migraciones.some(sql => sql.includes("FUNCTION public." + nombre + "(") && sql.includes("fecha_tentativa_carga"))).toBe(true);
  }
  expect(revision).toContain("aplicación remota");
});
