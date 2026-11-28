/**
 * CLI delgado para auditoría arquitectónica. Lógica en `scripts/lib/arch.ts`.
 * Uso: `bun run audit:arch`.
 */
import { runArchAudit, MAX_LINES } from "./lib/arch";

/** Deuda histórica de archivos > 200 líneas brutas (ESLint max-lines: 250 efectivas). */
const OVERSIZED_BASELINE = new Set<string>([
  "src/features/costeo/routes/CosteoTarifas.tsx",
  "src/features/costeo/services/tarifas/queries.ts",
  "src/components/ui/date-picker-mx-helpers.ts",
  "src/features/embarques/services/seguros.ts",
  "src/features/proformas/services/queries.ts",
]);

function header(title: string) {
  console.log(`\n${"=".repeat(64)}\n${title}\n${"=".repeat(64)}`);
}

const { hooksContextsDirectImports, componentsPagesDirectImports, oversized } = runArchAudit(process.cwd());
const unbaselinedOversized = oversized.filter((o) => !OVERSIZED_BASELINE.has(o.file));

header("Hooks/Contexts con import directo a @/integrations/supabase/client");
if (hooksContextsDirectImports.length === 0) console.log("✅ Ninguno");
else hooksContextsDirectImports.forEach((f) => console.log(`  • ${f}`));

header("Components/Pages con import directo a @/integrations/supabase/client");
if (componentsPagesDirectImports.length === 0) console.log("✅ Ninguno");
else componentsPagesDirectImports.forEach((f) => console.log(`  • ${f}`));

header(`Archivos productivos > ${MAX_LINES} líneas (Power-of-10 #4)`);
if (oversized.length === 0) console.log("✅ Ninguno");
else oversized.forEach(({ file, lines }) => {
  const tag = OVERSIZED_BASELINE.has(file) ? " [baseline]" : " [NUEVO]";
  console.log(`  • ${lines.toString().padStart(4)}  ${file}${tag}`);
});

console.log(
  `\nResumen: hooks/contexts=${hooksContextsDirectImports.length}  components/pages=${componentsPagesDirectImports.length}  oversized=${oversized.length} (unbaselined=${unbaselinedOversized.length})\n`,
);

if (
  hooksContextsDirectImports.length > 0 ||
  componentsPagesDirectImports.length > 0 ||
  unbaselinedOversized.length > 0
) {
  process.exit(1);
}
