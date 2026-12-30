import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { images, password, projects, jwtSecret } from "./local-config.mjs";

export const dir = path.dirname(fileURLToPath(import.meta.url));
export const root = path.resolve(dir, "../..");
export const paq = path.resolve(root, "../LibrePaq");
const namespace = process.env.PUENTE_DIRECT_REPLAY_ID;
if (namespace !== undefined && !/^replay-[0-9a-f]{32}$/.test(namespace)) {
  throw new Error("Identificador inválido para el replay independiente.");
}
export const net = namespace ? namespace + "-interno" : "pc-puente-interno";
const label = "dev.librecarga.puente-contable";
const scope = namespace || "local-v1";
const owner = process.env.PUENTE_LAB_ID;
if (owner && !/^[a-f0-9]{32}$/.test(owner)) throw Error("Identificador de laboratorio inválido");
const etiqueta = owner ? ["--label", "dev.librecarga.laboratorio=" + owner] : [];
export const containerName = (key, svc) => (namespace || "pc") + "-" + key + "-" + svc;
export function docker(args, opts = {}) {
  const r = spawnSync("docker", args, { encoding: "utf8", input: opts.input, maxBuffer: 128 * 1024 * 1024, windowsHide: true });
  if (r.error) throw r.error;
  if (r.status && !opts.ignore) throw new Error("Docker " + args[0] + ": " + (r.stderr || r.stdout).trim().slice(-2400));
  return r;
}
function inspect(what, name, fmt) {
  return docker([what, "inspect", "--format", fmt, name], { ignore: true });
}
export function assertLocalDocker() {
  const endpoint = process.env.DOCKER_HOST && !process.env.DOCKER_CONTEXT ? process.env.DOCKER_HOST :
    docker(["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"]).stdout.trim();
  if (!/^(npipe:\/\/\/\/\.\/pipe\/|unix:\/\/\/)/i.test(endpoint) &&
      !/^tcp:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+\/?$/i.test(endpoint)) {
    throw new Error("Este laboratorio requiere un motor Docker local.");
  }
}
export function ensureNet() {
  if (inspect("network", net, "{{.Name}}").status) docker(["network", "create", "--internal", "--label", label + "=" + scope, ...etiqueta, net]);
  if (inspect("network", net, '{{.Internal}} {{index .Labels "' + label + '"}}').stdout.trim() !== "true " + scope) {
    throw new Error("La red existente no es la red interna de pruebas.");
  }
}
export function service(key, svc, env, args = [], cmd = []) {
  const name = containerName(key, svc);
  const existing = inspect("container", name, '{{index .Config.Labels "' + label + '"}} {{.State.Running}}');
  if (!existing.status) {
    if (owner) throw Error("Se requiere un servicio nuevo: " + name);
    if (!existing.stdout.startsWith(scope + " ")) throw new Error("Nombre ocupado por un contenedor ajeno " + name);
    if (!existing.stdout.trim().endsWith(" true")) docker(["start", name]);
    return;
  }
  const envArgs = Object.entries(env).flatMap(([k, v]) => ["--env", k + "=" + v]);
  docker(["run", "-d", "--pull=never", "--name", name, "--label", label + "=" + scope, ...etiqueta, "--network", net, ...args, ...envArgs, images[svc], ...cmd]);
}
export function waitUntil(check, label, attempts = 120) {
  return (async () => {
    for (let i = 0; i < attempts; i++) {
      if (await check()) return;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    throw new Error("Tiempo agotado esperando " + label);
  })();
}
export function sql(key, sqlText, opts = {}) {
  const r = docker(["exec", "-i", containerName(key, "db"), "psql", "-U", "supabase_admin", "-d", opts.db || "postgres", "-v", "ON_ERROR_STOP=1", "-XqAt"], { input:sqlText, ...opts });
  return r.stdout.trim();
}
export async function startDb(key) {
  ensureNet();
  service(key, "db", { POSTGRES_PASSWORD: password, JWT_SECRET: jwtSecret },
    [],
    ["postgres", "-D", "/etc/postgresql", "-c", "config_file=/etc/postgresql/postgresql.conf", "-c", "cron.launch_active_jobs=off",
      // El replay de LC compara pg_class completo antes y después de las migraciones PNL.
      // Un autoanalyze paralelo de Auth cambia reltuples durante esa comprobación.
      ...(key === "lc" ? ["-c", "autovacuum=off"] : [])]);
  await waitUntil(() => docker(["exec",containerName(key, "db"),"pg_isready","-h","127.0.0.1","-U","supabase_admin"], {ignore:true}).status === 0, key + " PostgreSQL", 180);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const key of Object.keys(projects)) await startDb(key);
}
