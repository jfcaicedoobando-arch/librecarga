// Bun carga el lector fiscal real de Deno con la versión local fijada en el lockfile.
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const local = createRequire(import.meta.url);
Bun.plugin({
  name: "decimal-rep",
  setup(build) {
    build.onResolve({ namespace: "npm", filter: /^decimal\.js@/ }, ({ path }) => {
      assert.equal(path, "decimal.js@" + local("decimal.js/package.json").version);
      return { path: local.resolve("decimal.js") };
    });
  },
});

export const { getSource } = await import("../../supabase/functions/librepaq-sync/sources.ts");
