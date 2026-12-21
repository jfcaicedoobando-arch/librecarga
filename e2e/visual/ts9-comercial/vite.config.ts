import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const fixture = here("./fixture.ts");
const local = { host: "127.0.0.1", port: 8096, strictPort: true };

export default defineConfig({
  root: here("./"), publicDir: false, envDir: false, envPrefix: "LC_ISOLATED_TEST_",
  plugins: [react(), {
    name: "standalone-commercial",
    generateBundle() {
      for (const id of this.getModuleIds()) {
        if (/\/src\/(main\.tsx|App\.tsx|integrations\/supabase\/client\.)/.test(id.replaceAll("\\", "/"))) {
          this.error("El laboratorio no debe importar " + id);
        }
      }
    },
  }],
  resolve: { alias: [
    { find: /^@\/(integrations\/supabase\/client|services\/bitacora\/registrar|pdf\/emisor)$/, replacement: fixture },
    { find: /^@\/(hooks\/shared\/useOrgActiva|features\/catalogos\/hooks|features\/cotizacion\/services)$/, replacement: fixture },
    { find: /^@\/hooks\/shared$/, replacement: here("../../../src/hooks/shared/useMutationWithFeedback.ts") },
    { find: /^@\/features\/crm\/hooks$/, replacement: here("../../../src/features/crm/hooks/useLineage.ts") },
    { find: /^@\/features\/crm\/services$/, replacement: here("../../../src/features/crm/services/lineage.ts") },
    { find: /^@\/features\/operaciones\/hooks$/, replacement: here("../../../src/features/operaciones/domain/desempenoChart.ts") },
    { find: /^@\/features\/costeo$/, replacement: here("./costeo.ts") },
    { find: "@", replacement: here("../../../src") },
  ] },
  css: { postcss: here("../") },
  build: { outDir: here("../../../test-results/comercial-build"), emptyOutDir: true },
  preview: local,
  server: local,
});
