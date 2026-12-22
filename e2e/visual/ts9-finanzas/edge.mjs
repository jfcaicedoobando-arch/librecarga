import { spawn } from "node:child_process";
import { waitForRolePort } from "../../../scripts/puente/browser/role-port.mjs";
import { jwt } from "../../../scripts/puente/local-config.mjs";
import { address } from "../../../scripts/puente/local-fixtures.mjs";

export async function conEdge({ token, page, origin }, prueba) {
  const deno = spawn(process.env.PUENTE_DENO || "deno", [
    "run", "--no-config", "--cached-only", "--no-prompt", "--allow-env",
    "--allow-net=127.0.0.1:0,127.0.0.1:58431",
    "test-results/ts9-finanzas/proveedor.mjs",
  ], {
    windowsHide: true, stdio: ["ignore","ignore","pipe"],
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
      TEMP: process.env.TEMP, LOCALAPPDATA: process.env.LOCALAPPDATA,
      SUPABASE_URL: address("lc"), SUPABASE_SERVICE_ROLE_KEY: jwt("service_role"),
      SUPABASE_ANON_KEY: jwt("anon"), FACTURAPI_KEY_TS9_SANDBOX: "laboratorio-pac-local",
    },
  });
  try {
    const port = await waitForRolePort(deno);
    const post = async (name, body) => {
      const result = await fetch("http://127.0.0.1:" + port + "/functions/v1/" + name, {
        method:"POST", redirect:"error", headers:{ apikey:jwt("anon"), Authorization:"Bearer " + token, "Content-Type":"application/json" },
        body:JSON.stringify(body), signal:AbortSignal.timeout(15000),
      });
      const data = await result.json();
      if (!result.ok && data.error !== "ya_timbrado_rep") console.error(name,result.status,data.error);
      return { status:result.status, data };
    };
    await page.route(origin + "/functions/v1/{facturapi-*,cxc-recordatorio-*,user-management}", async route => {
      const req = route.request();
      const { status, data } = await post(req.url().split("/").at(-1), req.postDataJSON());
      return route.fulfill({ status, json:data });
    });
    return await prueba(post);
  } finally {
    deno.kill();
  }
}
