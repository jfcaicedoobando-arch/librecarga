// Puertos locales para ejecutar los entrypoints reales. Las dependencias se resuelven sin descargas.
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { mkdir } from "node:fs/promises";
const lc = resolve(import.meta.dir, "../../..");
const out = resolve(lc, "test-results/puente-browser/rep");
await mkdir(out, { recursive: true });
for (const name of ["mcp-librecarga", "mcp-librepaq", "facturapi-cancelar-rep","librecarga"]) {
  const root = (name === "mcp-librepaq" || name === "librecarga") ? resolve(lc, "../LibrePaq") : lc;
  const local = createRequire(resolve(root, "package.json"));
  const bundle = await Bun.build({
    entrypoints: [resolve(process.argv[2] === "--legacy" && root === lc ? resolve(lc, "../legacy") : root, "supabase/functions", name, "index.ts")],
    target: "node", format: "esm",
    plugins: [{
      name: "rep-offline",
      setup(builder) {
        builder.onResolve({ filter: /^npm:/ }, ({ path }) => ({
          path: local.resolve(path.slice(4).replace(/@[0-9][^/]*/, "")),
        }));
      },
    }],
  });
  if (!bundle.success) throw new AggregateError(bundle.logs);
  const source = await bundle.outputs[0].text();
  if (source.split("Deno.serve(").length !== 2) throw Error("Revisar entrypoint " + name);
  await Bun.write(resolve(out, name + ".mjs"), source.replace("Deno.serve(",
    'Deno.serve({hostname:"127.0.0.1",port:0,onListen:({port})=>console.error("PUENTE_LISTO "+port)},'));
}
