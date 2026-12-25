import { assertLocalDocker, containerName, docker, sql } from "../../../scripts/puente/local-docker.mjs";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

assertLocalDocker();
assert.equal(sql("lc", "select to_regclass('puente_test.migrations') is not null"), "t");
const users = {
  expediente_cliente: ["admin_a", "viewer_a", "super_u"],
  brokers_tenant_scope: ["admin_a", "sa", "broker_user"],
  tarifas_y_costeo: ["user_a", "user_b"],
};
const helpers = readFileSync("supabase/tests/rls/_helpers.sql", "utf8");
for (const file of [
  "scripts/ci/cotizacion-tc.test.sql",
  "supabase/tests/cotizacion_aceptada_hasta_confirmar.sql",
  "supabase/tests/rls/test_rls_almacenaje_cargos.sql",
  "supabase/tests/rls/test_rls_demoras_autorizacion.sql",
  ...Object.keys(users).map(name => "supabase/tests/rls/test_rls_" + name + ".sql"),
  "supabase/tests/proforma_operativa_consistencia.sql",
  "supabase/tests/proforma_conversion_requiere_aceptacion.sql",
  "supabase/tests/op116_agente_tramos.sql",
]) {
  let input = readFileSync(file, "utf8");
  assert.match(input, /^ROLLBACK;/im);
  assert.doesNotMatch(input, /^COMMIT;/im);
  // A diferencia de las suites de CI, el laboratorio usa GoTrue y conserva las FK.
  const name = file.split("test_rls_")[1]?.split(".")[0];
  if (users[name]) {
    const seed = users[name].map(id => "PERFORM pg_temp.seed_auth_user(" + id + ");").join("\n");
    input = input.replace(/INSERT INTO public\.organization_members/i, seed + "\n$&");
  }
  input = input.replace(/^\\i supabase\/tests\/rls\/_helpers.sql\s*$/m, () => helpers);
  if (file.endsWith("cotizacion-tc.test.sql")) {
    input = input.replace(/^BEGIN;/m, `BEGIN;
SET LOCAL ROLE postgres;
INSERT INTO public.clientes(organization_id, nombre, email)
SELECT organization_id, 'Cliente local TC', 'tc@example.invalid' FROM public.organization_members
WHERE role = 'admin_org' ORDER BY organization_id LIMIT 1;
RESET ROLE;`);
  }
  // El DELETE debe llegar a la política del rol viewer. Storage habilita este
  // contexto solo al ejecutar su API. Se revierte al terminar la transacción.
  if (name === "expediente_cliente") {
    input = input.replace(/^BEGIN;/m, "BEGIN; SET LOCAL storage.allow_delete_query = 'true';");
  }
  const result = docker(["exec", "-i", containerName("lc", "db"), "psql", "-XqAt", "-U", file.endsWith("cotizacion-tc.test.sql") ? "supabase_admin" : "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1"], {
    input, ignore: true,
  });
  if (result.status !== 0 || /saltados|skipped/i.test(result.stderr)) {
    console.error("FAIL", file, result.stderr.slice(-1000));
    process.exitCode = 1;
  } else console.log("PASS", file);
}
