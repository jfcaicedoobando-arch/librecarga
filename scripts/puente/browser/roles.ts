// Empaquetar sólo la función real de permisos de la empresa, con las dependencias instaladas.
import { createRequire } from "node:module";
import { resolve } from "node:path";
const root = resolve(import.meta.dir, "../../../../LibrePaq");
const resolveLocal = createRequire(resolve(root, "package.json"));
const result = await Bun.build({
  entrypoints: [resolve(root, "supabase/functions/workspace-invites/index.ts")],
  target: "node",
  format: "esm",
  plugins: [{
    name: "supabase-local",
    setup(builder) {
      builder.onResolve({ filter: /^jsr:@supabase\/supabase-js@2$/ }, () => ({
        path: resolveLocal.resolve("@supabase/supabase-js"),
      }));
    },
  }],
});
if (!result.success) throw new AggregateError(result.logs);
const source = await result.outputs[0].text();
if (source.split("Deno.serve(").length !== 2) throw Error("Revisar entrada workspace-invites");
await Bun.write(
  resolve(import.meta.dir, "../../../test-results/puente-browser/roles.mjs"),
  source.replace("Deno.serve(", 'Deno.serve({hostname:"127.0.0.1",port:0,onListen:({port})=>console.error("PUENTE_LISTO "+port)},'),
);
