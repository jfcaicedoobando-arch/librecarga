// Un UUID distinto aísla los dos PG, sus servicios de plataforma y la red de cada ejecución.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";

async function runDirect(keys, review = false) {
  const namespace = "replay-" + randomUUID().replaceAll("-", "");
  process.env.PUENTE_DIRECT_REPLAY_ID = namespace;
  const { assertLocalDocker, containerName, dir, docker, net, sql, waitUntil } = await import("./local-docker.mjs");
  const { startPlatform } = await import("./local-services.mjs");
  assertLocalDocker();
  const names = keys.flatMap(key => ["db", "auth", "rest", "storage"].map(svc => containerName(key, svc)));
  const occupied = docker(["ps", "-a", "--format", "{{.Names}}"]).stdout.trim().split(/\r?\n/);
  assert.ok(names.every(name => !occupied.includes(name)), "Contenedor de destino ocupado");
  const networks = docker(["network", "ls", "--format", "{{.Name}}"]).stdout.trim().split(/\r?\n/);
  assert.ok(!networks.includes(net), "La red de destino ya existe");
  const label = "dev.librecarga.puente-contable=" + namespace;
  try {
    for (const key of keys) {
      await startPlatform(key);
      await waitUntil(() => {
        try {
          const health = "http://" + containerName(key, "auth") + ":9999/health";
          const result = docker(["exec", containerName(key, "storage"), "node", "-e",
            "fetch(process.argv[1]).then(r=>process.exit(r.ok ? 0 : 1)).catch(()=>process.exit(1))", health], { ignore: true });
          return result.status === 0 && sql(key, "SELECT to_regclass('storage.objects') IS NOT NULL") === "t";
        } catch { return false; }
      }, key + " plataforma independiente");
      assert.equal(sql(key, "SHOW cron.launch_active_jobs"), "off");
      assert.equal(sql(key, "SELECT current_setting('server_version_num')::int / 10000"), "17");
      assert.equal(sql(key, "SELECT to_regclass('puente_test.migrations') IS NULL"), "t");
      execFileSync(process.execPath, [path.join(dir, "local-replay.mjs"), key], { stdio: "inherit" });
      const bridge = key === "lc" ? "public.lp_connections" : "public.lc_links";
      assert.equal(sql(key, "SELECT to_regclass('" + bridge + "') IS NOT NULL"), "t");
      console.log(key, "migraciones en PG nuevo:", sql(key, "SELECT count(*) FROM puente_test.migrations"));
    }
    execFileSync(process.execPath, [path.join(dir, "local-sql.mjs"), ...keys], { stdio: "inherit" });
    if (review) {
      const { checkConciliacion } = await import("./browser/conciliacion-2027.mjs");
      await checkConciliacion(keys);
    }
  } finally {
    // Las etiquetas y la lista exacta delimitan el retiro aun cuando sólo alcanzó a arrancar un servicio.
    const owned = docker(["ps", "-a", "--filter", "label=" + label, "--format", "{{.Names}}"])
      .stdout.trim().split(/\r?\n/).filter(name => names.includes(name));
    if (owned.length) docker(["rm", "-f", "-v", ...owned]);
    const ownedNetwork = docker(["network", "ls", "--filter", "label=" + label, "--format", "{{.Name}}"])
      .stdout.trim().split(/\r?\n/);
    if (ownedNetwork.includes(net)) docker(["network", "rm", net]);
  }
}

const args = process.argv.slice(2);
if (!args.length || (args.length === 1 && ["--plan", "--help"].includes(args[0]))) {
  console.log("Replay directo opcional: --run crea una red Docker interna y dos PG17 nuevos con UUID propio.");
  console.log("Con --run --lc verifica sólo LibreCarga sin necesitar el repositorio de LibrePaq.");
  console.log("Con --run --conciliacion-2027-lc incluye el navegador sólo para LibreCarga.");
  console.log("Prepara Auth/REST/Storage, aplica el historial de cada worktree de una sola vez, comprueba los catálogos y ejecuta ambas suites SQL con ROLLBACK.");
  console.log("La red y los contenedores temporales se retiran al terminar. El plan no accede a Docker.");
} else if (args.length === 1 && args[0] === "--run") {
  await runDirect(["lc", "lp"]);
} else if (args.length === 2 && args[0] === "--run" && args[1] === "--conciliacion-2027") {
  await runDirect(["lc", "lp"], true);
} else if (args.length === 2 && args[0] === "--run" && args[1] === "--conciliacion-2027-lc") {
  await runDirect(["lc"], true);
} else if (args.length === 2 && args[0] === "--run" && args[1] === "--lc") {
  await runDirect(["lc"]);
} else {
  throw new Error("Uso: node scripts/puente/local-replay-direct.mjs [--plan | --run [--lc | --conciliacion-2027 | --conciliacion-2027-lc]]");
}
