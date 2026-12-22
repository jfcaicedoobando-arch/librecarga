import { existsSync } from "node:fs";
import { join } from "node:path";
import { paq, root } from "./local-docker.mjs";

// Se comprueba la versión probada, nunca se elige la expectativa según el resultado.
const migration = name => existsSync(join(paq, "supabase/migrations", name));
export const accrualChecks = migration("20261229000013_librecarga_devengos.sql");
export const evidenceChecks = migration("20261230000001_erp_conciliacion_documental.sql");
export const evidenceSource = existsSync(join(root, "drizzle/migrations/0217_evidencia_bancaria.sql"));
export const treasuryChecks = migration("20261229000011_librecarga_control_tesoreria.sql");
export const accrualSource = existsSync(join(root, "drizzle/migrations/0210_librepaq_soporte_devengos.sql"));
