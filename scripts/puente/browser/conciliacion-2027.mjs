// Solo se invoca desde la reconstrucción desechable. Chromium y PostgREST se comunican por la red interna.
import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { root, paq, sql, docker, containerName, net, assertLocalDocker } from "../local-docker.mjs";
import { jwt } from "../local-config.mjs";
import { checkStatements } from "./estados-2027.mjs";

const namespace = process.env.PUENTE_DIRECT_REPLAY_ID;
assertLocalDocker();
assert.match(namespace ?? "", /^replay-[a-f0-9]{32}$/);
assert.equal(docker(["network", "inspect", net, "--format", "{{.Internal}}"]).stdout.trim(), "true");
const actor = "11110000-1000-4000-8000-000000000001";
const account = "11110000-1000-4000-8000-000000000002";
const scope = { company: "demo", account: "demobank", year: 2026, month: 10 };
function seed(key) {
  for (const service of ["db", "rest"]) {
    assert.equal(
      docker([
        "inspect",
        containerName(key, service),
        "--format",
        '{{index .Config.Labels "dev.librecarga.puente-contable"}}',
      ]).stdout.trim(),
      namespace,
    );
  }
  assert.equal(sql(key, "SHOW cron.launch_active_jobs"), "off");
  const input = readFileSync(new URL("./conciliacion-" + key + ".sql", import.meta.url), "utf8");
  docker(
    [
      "exec",
      "-i",
      containerName(key, "db"),
      "psql",
      "-XqAt",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "postgres",
      "-d",
      "postgres",
    ],
    { input },
  );
}
function rpc(key, fn, input) {
  if (key === "lc" && fn === "estado_cuenta_bancario") {
    assert.deepEqual(input, { p_cuenta_bancaria_id: account, p_desde: "2026-11-28", p_hasta: "2026-11-28" });
  } else {
    assert.ok(["banco_operar", "invoice_documentar", "erp27_bank", "erp27_fiscal", "banco_estado_pdf", "erp27_statements"].includes(fn));
  }
  const result = docker(
    [
      "exec",
      "-i",
      containerName(key, "db"),
      "curl",
      "-sS",
      "--max-time",
      "10",
      "-H",
      "Content-Type: application/json",
      "-H",
      "Authorization: Bearer " + jwt("authenticated", actor),
      "--data-binary",
      "@-",
      "-w",
      "\\n%{http_code}",
      "http://" + containerName(key, "rest") + ":3000/rpc/" + fn,
    ],
    { input: JSON.stringify(input) },
  ).stdout;
  const split = result.lastIndexOf("\n");
  const body = result.slice(0, split),
    status = Number(result.slice(split + 1));
  assert.equal(status, 200, fn + " " + status + " " + body.slice(0, 200));
  return { contentType: "application/json", status, body };
}
function app(lc) {
  const target = lc
    ? 'import {BandejaEvidencia} from "@/features/tesoreria/components/BandejaEvidencia"; import {ExpedienteInvoice} from "@/features/cxp/components/detalle/ExpedienteInvoice";'
    : 'import {BankPreview,FiscalInbox} from "@/views/fiscal-bancos/RevisionDocumental";';
  const panel = lc
    ? '<BandejaEvidencia cuenta="11110000-1000-4000-8000-000000000002" periodo="2026-11"/><ExpedienteInvoice id="11110000-1000-4000-8000-000000000003" editar={true}/>'
    : "<BankPreview scope={scope} refresh={()=>{}}/><FiscalInbox scope={scope} refresh={()=>{}}/>";
  return (
    target +
    'import React from "react"; import {createRoot} from "react-dom/client"; import {QueryClient,QueryClientProvider} from "@tanstack/react-query";const scope=' +
    JSON.stringify(scope) +
    ';createRoot(document.getElementById("root")).render(<QueryClientProvider client={new QueryClient()}>' +
    panel +
    "</QueryClientProvider>);"
  );
}
async function bundle(repo, makeApp = app) {
  const { build } = await import(pathToFileURL(path.join(repo, "node_modules/vite/dist/node/index.js")));
  const fake = "http://127.0.0.1:55329";
  const define = Object.fromEntries(
    Object.entries({
      VITE_SUPABASE_URL: fake,
      VITE_CONCILIACION_2027: "true",
      VITE_SUPABASE_PUBLISHABLE_KEY: "local-demo-only",
      VITE_SUPABASE_ANON_KEY: "local-demo-only",
    }).map(([k, v]) => ["import.meta.env." + k, JSON.stringify(v)]),
  );
  define["process.env.NODE_ENV"] = JSON.stringify("production");
  const entry = path.join(repo, "src/demo-2027.tsx").replaceAll("\\", "/");
  const res = await build({
    configFile: false,
    envFile: false,
    root: repo,
    mode: "test",
    logLevel: "error",
    resolve: { alias: { "@": path.join(repo, "src") } },
    define,
    plugins: [
      {
        name: "local-only",
        resolveId(id) {
          if (id.endsWith("demo-2027.tsx")) return entry;
        },
        load(id) {
          if (id.endsWith("demo-2027.tsx")) return makeApp(repo === root);
        },
      },
    ],
    build: {
      write: false,
      minify: false,
      lib: { entry, formats: ["es"], fileName: "test" },
      rollupOptions: { output: { codeSplitting: false } },
    },
  });
  const files = [res].flat().flatMap((r) => r.output);
  const js = files.find((x) => x.isEntry);
  assert.ok(js);
  // Vite genera el worker de cotejo como recurso independiente. Servir únicamente
  // los scripts de este build en memoria, nunca buscar archivos por URL en disco.
  const scripts = new Map([["/test.js", js.code]]);
  for (const file of files) {
    if (file === js || !file.fileName.endsWith(".js")) continue;
    const content = file.code ?? file.source;
    scripts.set("/" + file.fileName, typeof content === "string" ? content : Buffer.from(content));
  }
  return scripts;
}
async function check(browser, repo) {
  const scripts = await bundle(repo);
  if (repo === root) {
    const original = Buffer.from("Fecha,Referencia,Cargo\n2026-11-27,T-10,20\n2026-11-28,T-UX-37,37.25").toString("base64");
    const result = rpc("lc", "banco_operar", {
      p_cuenta: account,
      p_accion: "recibir",
      p_datos: {
        original,
        archivo: "test.csv",
        moneda: "USD",
        inicio: "2026-11-01",
        fin: "2026-11-30",
        filas: [
          { fecha: "2026-11-27", referencia: "T-10", concepto: "Orden", cargo: 20, abono: 0 },
          { fecha: "2026-11-28", referencia: "T-UX-37", concepto: "SPEI a proveedor", cargo: 37.25, abono: 0 },
        ],
      },
    });
    assert.equal(JSON.parse(result.body).nuevas, 2);
  }
  const page = await browser.newPage({ viewport: { width: 390, height: 820 }, serviceWorkers: "block" });
  const errors = [],
    writes = [];
  page.on("pageerror", (e) => errors.push(e.stack?.slice(0, 230)));
  page.setDefaultTimeout(6500);
  await page.context().route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== "http://127.0.0.1:55329") {
      errors.push("Conexión ajena al ensayo");
      return route.abort();
    }
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: '<div id="root"></div><script type="module" src="/test.js"></script>',
      });
    if (req.method() === "GET" && scripts.has(url.pathname))
      return route.fulfill({ contentType: "text/javascript", body: scripts.get(url.pathname) });
    if (!url.pathname.startsWith("/rest/v1/rpc/")) return route.abort();
    const input = req.postDataJSON();
    if (
      input.p_selection ||
      input.p_decision ||
      input.p_accion === "confirmar" || input.p_accion === "revertir" ||
      (url.pathname.endsWith("invoice_documentar") && input.p_datos)
    )
      writes.push(input);
    try {
      return await route.fulfill(rpc(repo === root ? "lc" : "lp", url.pathname.split("/").at(-1), input));
    } catch (e) {
      errors.push(e.message);
      return route.abort();
    }
  });
  try {
    await page.goto("http://127.0.0.1:55329/");
    await page.getByText("Seleccionar exactas").click();
    assert.equal(writes.length, 0);
    if (repo === root) {
      await page.getByText("Confirmar selección (1)").click();
      await page.getByText("Cruce bancario confirmado.").waitFor();
      assert.equal(writes[0].p_datos.partidas[0].movimiento, "11110000-1000-4000-8000-000000000004");
      const tarjeta = page.getByRole("listitem").filter({ hasText: "T-UX-37" });
      await tarjeta.getByRole("button", { name: "Detalle", exact: true }).click();
      await page.getByRole("textbox", { name: /Justificación/ }).fill("Orden bancaria T-UX-37 cotejada con el pago UX-37.");
      await page.getByRole("button", { name: "Aplicar USD 37.25", exact: true }).click();
      assert.equal(writes.length, 1);
      await page.getByRole("button", { name: /Vincular cargo por USD 37\.25/ }).click();
      await page.getByText(/Aplicado USD 37\.25.*Pendiente USD 0\.00/).waitFor();
      assert.equal(writes[1].p_datos.partidas[0].movimiento, "11110000-1000-4000-8000-000000000006");
      const detalle = page.getByRole("region", { name: "Detalle de la línea bancaria" });
      await detalle.getByText("Vínculo bancario confirmado en LibreCarga").waitFor();
      assert.equal(await detalle.getByRole("textbox", { name: /Justificación/ }).isVisible(), false);
      assert.equal(await page.getByText("Seleccionar exactas").isDisabled(), true);
      await detalle.getByRole("button", { name: "Revertir vínculo" }).click();
      assert.equal(await page.getByRole("button", { name: "Confirmar reversión" }).isDisabled(), true);
      await page.getByRole("button", { name: "Cancelar", exact: true }).click();
      assert.equal(writes.length, 2);
      for (const name of ["pais", "identificacion", "beneficiario", "transporte", "comprobante", "remesa"])
        await page.locator("[name=" + name + "]").fill(name === "pais" ? "CHN" : "Referencia");
      await page.locator("[name=fin_servicio]").fill("03/10/2026");
      await page.getByText("Guardar versión").click();
      await page.getByText("Versión guardada.").waitFor();
      assert.equal(writes[2].p_datos.fin_servicio, "2026-10-03");
    } else {
      await page.getByText("Confirmar selección (1)").click();
      await page.getByText(/Vínculos confirmados/).waitFor();
      assert.equal(writes[0].p_selection[0].line_id, "democ");
      await page.locator("summary").click();
      await page.getByText(/INV-01/).click();
      await page.locator("[name=nature]").selectOption("Costo");
      await page.locator("[name=decision]").selectOption("Parcial");
      await page.locator("[name=percentage]").fill("42.5");
      await page.locator("[name=reason]").fill("Dictamen de prueba");
      await page.getByText("Guardar dictamen").click();
      await page.getByText("Guardar dictamen").waitFor({ state: "hidden" });
      assert.equal(writes[1].p_decision.percentage, "42.5");
    }
    assert.equal(writes.length, repo === root ? 3 : 2);
    assert.deepEqual(errors, []);
    if (repo === root) {
      assert.equal(sql("lc", "select count(*) from public.banco_aplicaciones"), "2");
      assert.equal(sql("lc", "select fin_servicio from public.invoice_expediente"), "2026-10-03");
    } else {
      assert.equal(sql("lp", "select count(*) from public.erp27_matches where company_id='demo'"), "1");
      assert.equal(sql("lp", "select deductible_pct from public.cfdi_documents where id='demodoc'"), "42.50");
    }
    console.log(path.basename(repo), "confirmación humana y revisión documental correctas");
  } catch (err) {
    console.error(errors, (await page.locator("body").innerText()).slice(0, 350));
    throw err;
  } finally {
    await page.close();
  }
}
export async function checkConciliacion(keys) {
  assert.ok(keys.includes("lc") && keys.every((key) => key === "lc" || key === "lp"));
  for (const key of keys) seed(key);
  const browser = await chromium.launch({ headless: true });
  try {
    for (const key of keys) await check(browser, key === "lc" ? root : paq);
    if (keys.includes("lp")) {
      await checkStatements(browser, bundle, rpc, root, paq);
      if (process.env.PUENTE_VOLUMEN_BANCARIO === "1") {
        const { checkVolume } = await import("./volumen-bancario.mjs");
        await checkVolume();
      }
    }
  } finally {
    await browser.close();
  }
}
