// Se ejecuta con Bun. Los archivos generados permanecen fuera de supabase/functions.
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { copyFile, mkdir } from "node:fs/promises";

const root = resolve(import.meta.dirname, "../../..");
const requireLocal = createRequire(resolve(root, "package.json"));
const dir = resolve(root, "test-results/ts9-finanzas");
await mkdir(dir, { recursive:true });
await copyFile(resolve(import.meta.dirname, "proveedor.mjs"), resolve(dir, "proveedor.mjs"));
for (const fn of ["facturapi-emitir", "facturapi-emitir-rep", "facturapi-cancelar", "facturapi-emitir-nota-credito", "cxc-recordatorio-destinatario", "cxc-recordatorio-confirmar", "user-management"]) {
  const bundle = await Bun.build({
    entrypoints:[resolve(root, "supabase/functions", fn, "index.ts")],
    target:"node",format:"esm",
    plugins:[{
      name:"dependencias-locales",
      setup(builder) {
        builder.onResolve({ filter:/^npm:/ }, ({path}) => ({
          path: requireLocal.resolve(path.replace(/^npm:/,"").replace(/@[0-9][^/]*$/,"")),
        }));
        builder.onLoad({ filter:/[\\/]transactional-email-templates[\\/]send-email\.ts$/ }, () => ({
          contents: `export async function sendTemplateEmail(name, email) {
            if (name !== "recordatorio-cobranza" || email !== "cobranza@example.test") throw Error("Correo inesperado");
            return { sent: true };
          }`,
          loader: "js",
        }));
      },
    }],
  });
  if (!bundle.success) throw new AggregateError(bundle.logs);
  const body = await bundle.outputs[0].text();
  if (body.split("Deno.serve(").length !== 2) throw Error("Revisar arranque " + fn);
  await Bun.write(resolve(dir,fn + ".mjs"), body.replace("Deno.serve(", "export default ("));
}
