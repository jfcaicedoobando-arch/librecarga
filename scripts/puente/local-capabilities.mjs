import { existsSync } from "node:fs";
import { join } from "node:path";
import { paq } from "./local-docker.mjs";

// Se comprueba la versión probada, nunca se elige la expectativa según el resultado.
const migration = name => existsSync(join(paq, "supabase/migrations", name));
export const accrualChecks = migration("20261229000013_librecarga_devengos.sql");
export const treasuryChecks = migration("20261229000011_librecarga_control_tesoreria.sql");
