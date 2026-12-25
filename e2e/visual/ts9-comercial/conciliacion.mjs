import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { build } from "vite";
import { checkNetwork } from "../../../scripts/puente/browser/apps.mjs";
import { jwt } from "../../../scripts/puente/local-config.mjs";
import { root, sql } from "../../../scripts/puente/local-docker.mjs";
import { address, email, login, user } from "../../../scripts/puente/local-fixtures.mjs";

checkNetwork();
const origin = address("lc");
assert.equal(sql("lc", "SHOW cron.launch_active_jobs"), "off");
assert.equal(await (await fetch(origin + "/health", { redirect: "error" })).text(), "puente-local-lc");
const sizes = [199, 200, 201, 999, 1000, 1001];
const [org, client, agent, supplier, category] = Array.from({ length: 5 }, () => randomUUID());
const tag = org.slice(0, 8);
const baseline = resolve(process.argv.slice(2).find(arg => !arg.startsWith("--")) ?? "../reference/LibreCarga");
assert.notEqual(baseline, resolve(root));
const cases = sizes.map(n => ({ n, emb: randomUUID(), cot: randomUUID(), bill: randomUUID() }));
const admin = await login("lc", "lc-admin-b");
const outsider = { userId: admin.user.id, token: admin.access_token, role: "admin_org",
  organizationId: sql("lc", `SELECT organization_id FROM organization_members WHERE user_id='${admin.user.id}'`) };
const actors = {};
for (const role of ["admin_org", "cliente", "agente_carga"]) {
  const name = "costos-" + tag + "-" + role;
  const userId = await user("lc", name);
  const { access_token: token } = await login("lc", name);
  actors[role] = { role, userId, token, organizationId: org };
}
assert.ok(outsider.organizationId && outsider.organizationId !== org);

// Instantáneas sintéticas. Solo la siembra omite los disparadores del flujo de
// aceptación. Las consultas usan el SDK de Supabase con el JWT local de GoTrue.
sql("lc", `BEGIN;
  INSERT INTO organizations(id,nombre,onboarding_completado) VALUES ('${org}','Costos ${tag}',true);
  INSERT INTO organization_members(organization_id,user_id,role) VALUES ('${org}','${actors.admin_org.userId}','admin_org');
  INSERT INTO user_roles(user_id,role) VALUES ${Object.values(actors).map(a => `('${a.userId}','${a.role}')`).join(",")}
    ON CONFLICT(user_id) DO UPDATE SET role=excluded.role;
  INSERT INTO clientes(id,nombre,organization_id,email) VALUES ('${client}','Cliente ${tag}','${org}','${email("costos-" + tag + "-cliente")}');
  INSERT INTO client_users(cliente_id,user_id,organization_id) VALUES ('${client}','${actors.cliente.userId}','${org}');
  INSERT INTO proveedores(id,nombre,organization_id,email,tipo)
    VALUES ('${supplier}','Proveedor ${tag}','${org}','${email("costos-" + tag + "-agente_carga")}','Agente de Carga');
  INSERT INTO costeo_agentes(id,proveedor_id,nombre,organization_id) VALUES ('${agent}','${supplier}','Agente ${tag}','${org}');
  INSERT INTO agente_users(agente_id,user_id,organization_id) VALUES ('${agent}','${actors.agente_carga.userId}','${org}');
  INSERT INTO presupuesto_categorias(id,nombre,organization_id) VALUES ('${category}','Costos ${tag}','${org}');
  SET LOCAL session_replication_role=replica;
  CREATE TEMP TABLE casos(n int,emb uuid,cot uuid,bill uuid) ON COMMIT DROP;
  INSERT INTO casos VALUES ${cases.map(c => `(${c.n},'${c.emb}','${c.cot}','${c.bill}')`).join(",")};
  CREATE TEMP TABLE filas ON COMMIT DROP AS
    SELECT n,emb,cot,bill,i,gen_random_uuid() cc,gen_random_uuid() costo,'Flete '||i concepto,
           CASE WHEN i%2=1 THEN 'MXN' ELSE 'USD' END moneda, CASE WHEN i%2=1 THEN 102 ELSE 1836 END real
    FROM casos CROSS JOIN LATERAL generate_series(1,n) AS i;
  INSERT INTO cotizaciones(id,organization_id,cliente_id,folio,modo,tipo,estado,version,version_aceptada,embarque_id,tipo_cambio_usd)
    SELECT cot,'${org}','${client}','T-${tag}-'||n,'Marítimo','Importación','En operación',CASE WHEN n=201 THEN 2 ELSE 1 END,1,emb,18 FROM casos;
  INSERT INTO cotizacion_costos(id,cotizacion_id,organization_id,concepto,moneda,costo_unitario)
    SELECT cc,cot,'${org}',concepto,moneda,CASE WHEN n=201 THEN 150 ELSE 100 END FROM filas;
  INSERT INTO cotizacion_costos_historico(cotizacion_id,version,organization_id,origen_costo_id,concepto,moneda,costo_unitario,costo_total)
    SELECT cot,1,'${org}',cc,concepto,moneda,100,100 FROM filas WHERE n=201;
  INSERT INTO embarques(id,expediente,cliente_id,agente_id,organization_id,modo,tipo,estado,incoterm,cotizacion_id,tipo_cambio_usd,tarifa_delta_jsonb)
    SELECT emb,'ELCCR${parseInt(tag,16)}'||n,'${client}','${agent}','${org}','Marítimo','Importación','Confirmado','FOB',cot,18,
      jsonb_build_object('costos_refrescados',jsonb_agg(jsonb_build_object(
        'concepto',concepto,'moneda',moneda,'monto_actual',101) ORDER BY i DESC)) FROM filas GROUP BY emb,n,cot;
  INSERT INTO conceptos_costo(id,organization_id,embarque_id,concepto,moneda,monto,origen,cotizacion_costo_origen_id)
    SELECT costo,'${org}',emb,concepto,moneda::moneda,101,'cotizacion',cc FROM filas;
  INSERT INTO proveedor_facturas(id,organization_id,embarque_id,proveedor_id,categoria_presupuesto_id,
      folio_interno,folio_proveedor,estado,estado_aprobacion,moneda,tipo_cambio_usd,subtotal,iva,total)
    SELECT bill,'${org}',emb,'${supplier}','${category}','F-${tag}-'||n,'P-${tag}-'||n,'Vigente','aprobada',
      'MXN',18,sum(real),0,sum(real) FROM filas GROUP BY bill,emb,n;
  INSERT INTO proveedor_facturas_conceptos(organization_id,proveedor_factura_id,concepto_costo_id,monto)
    SELECT '${org}',bill,costo,real FROM filas;
COMMIT;`);

async function bundle(path) {
  const entry = fileURLToPath(new URL("conciliacion-browser.mjs", import.meta.url));
  const { output } = await build({
    root: resolve(path), configFile: false, envDir: false, publicDir: false, logLevel: "error",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    resolve: { alias: [
      { find: "@/integrations/supabase/client", replacement: entry },
      { find: "@", replacement: resolve(path, "src") },
    ] },
    build: { target: "es2022", write: false, lib: { entry, formats: ["iife"], name: "medicion" } },
  }).then(result => Array.isArray(result) ? result[0] : result);
  const compiled = output.find(file => file.isEntry);
  const source = resolve(path, "src/features/embarques/services/reconciliacion3Columnas.helpers.ts");
  assert.ok(compiled.moduleIds.some(id => resolve(id) === source), "No se usó " + source);
  return compiled.code;
}
const browser = await chromium.launch({ args: ["--disable-background-networking", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const failures = [];
  page.on("pageerror", e => failures.push(e.message));
  await page.goto(origin + "/health");
  for (const [key, path] of [["base", baseline], ["candidata", root]]) {
    const code = await bundle(path);
    await page.addScriptTag({ content: code + `\nwindow.${key} = medicion;` });
  }
  const measure = (key, actor, id, cap = 0) => page.evaluate(([key, actor, id, anon, cap]) =>
    window[key].medir(actor, id, anon, cap), [key, actor, id, jwt("anon"), cap]);
  for (const { n, emb } of cases) {
    const ms = { base: [], candidata: [] };
    const stats = {};
    for (let i=0; i < (n === 1001 ? 6 : 1); i++) {
      const results = {};
      for (const key of i%2 ? ["candidata", "base"] : ["base", "candidata"]) {
        const { result, error, elapsed, requests, bytes } = await measure(key, actors.admin_org, emb);
        assert.equal(error, null);
        assert.equal(result.filas.length, n);
        assert.ok(result.filas.every(row => row.cotizado === 100 && row.refrescado === 101 && row.real === 102));
        const factor = Math.ceil(n/2) + 18 * Math.floor(n/2);
        assert.equal(result.resumen.total_cotizado, 100 * factor);
        assert.equal(result.resumen.total_refrescado, 101 * factor);
        assert.equal(requests.conceptos_costo, n < 1000 ? 1 : 2);
        assert.equal(requests.proveedor_facturas_conceptos, Math.ceil(n/200) + (n < 1000 ? 1 : 2));
        assert.equal(result.resumen.total_real, 102 * factor);
        assert.equal(result.resumen.filas_pendientes, 0);
        const total = Object.values(requests).reduce((sum, count) => sum + count, 0);
        assert.equal(requests.obtener_costos_cotizacion_version, key === "candidata" && n > 1000 ? 2 : 1);
        stats[key] ??= { requests, total, bytes };
        assert.deepEqual({ requests, total, bytes }, stats[key]);
        results[key] = result;
        if (n !== 1001 || i > 0) ms[key].push(elapsed);
      }
      assert.deepEqual(results.base, results.candidata);
    }
    const mediana = series => [...series].sort((a,b) => a-b)[Math.floor(series.length/2)];
    console.log(JSON.stringify({ n, stats, ms, medianMs: [mediana(ms.base), mediana(ms.candidata)] }));
  }
  for (const actor of [actors.cliente, actors.agente_carga, outsider]) {
    const [a, b] = await Promise.all(["base", "candidata"].map(key => measure(key, actor, cases[0].emb)));
    assert.deepEqual(a.result, b.result);
    assert.equal(a.error, b.error);
    assert.deepEqual(a.requests, b.requests);
    assert.equal(a.bytes, b.bytes);
    if (actor === outsider) assert.equal(a.result.filas.length, 0);
    else assert.match(a.error, /No autorizado|no está disponible/);
    console.log("PASS", actor === outsider ? "otra organización" : actor.role, a.error ?? "sin filas");
  }
  // PostgREST aplica un límite explícito por respuesta sin cambiar la configuración del laboratorio.
  if (process.argv.includes("--limite-rpc")) {
    for (const key of ["base", "candidata"]) {
      const { result, error } = await measure(key, actors.admin_org, cases.at(-1).emb, 1000);
      assert.equal(error, null);
      if (key === "candidata") assert.equal(result.resumen.total_cotizado, 950100);
      console.log("RPC con tope simulado", key, result.resumen.total_cotizado, "esperado", 950100);
    }
    const historical = await measure("candidata", actors.admin_org, cases.find(c => c.n === 201).emb, 127);
    assert.equal(historical.error, null);
    assert.equal(historical.requests.obtener_costos_cotizacion_version, 2);
    assert.equal(historical.result.resumen.total_cotizado, 190100);
    console.log("PASS versión histórica 201 costos con tope 127");
  }
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
}
