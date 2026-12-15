// Produce los dos main-service para el runtime Deno sin acceso externo.
import { dirname, resolve } from "node:path";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";

const local = resolve(import.meta.dir, "../..");
const workspace = dirname(local);
for (const [name, repo, fn] of [["lp", "LibrePaq", "librecarga"], ["lc", "LibreCarga", "librepaq-sync"]]) {
  const root = name === "lc" ? local : resolve(workspace, repo);
  const dir = resolve(workspace, "edge-" + name);
  await mkdir(dir, { recursive: true });
  const entry = resolve(root, "supabase/functions", fn, "index.ts");
  if (!await Bun.file(entry).exists()) throw new Error("Falta la función " + fn + " en " + root);
  const resolveLocal = createRequire(resolve(root, "package.json"));
  const bundle = await Bun.build({
    entrypoints: [entry],
    // El alcance de errores de LibreCarga usa node:async_hooks, nativo en Deno.
    target: name === "lc" ? "node" : "browser",
    format: "esm",
    plugins: [{
      name: "offline-npm",
      setup(builder) {
        builder.onResolve({ filter: /^npm:/ }, ({ path }) => {
          const pkg = path.replace(/^npm:/, "").replace(/@[0-9][^/]*$/, "");
          return { path: resolveLocal.resolve(pkg) };
        });
      },
    }],
  });
  if (!bundle.success) throw new AggregateError(bundle.logs, "Falló " + fn);
  await Bun.write(resolve(dir, "index.ts"), await bundle.outputs[0].text());
  console.log(fn, dirname(entry), bundle.outputs[0].size);
}
