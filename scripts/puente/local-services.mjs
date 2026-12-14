import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import { containerName, dir, root, service, startDb, sql, waitUntil } from "./local-docker.mjs";
import { jwtSecret, jwt, password, projects } from "./local-config.mjs";

export const cronSecret = "cron-solo-pruebas-puente-contable";
export async function startPlatform(key) {
  await startDb(key);
  const pgHost = containerName(key, "db");
  const db = (user) => "postgres://" + user + ":" + password + "@" + pgHost + ":5432/postgres";
  const external = "http://127.0.0.1:" + projects[key].gateway;
  const anon = jwt("anon"), role = jwt("service_role");
  // El initdb de la imagen crea estos roles; el laboratorio fija credenciales propias.
  sql(key, ["authenticator","supabase_auth_admin","supabase_storage_admin"].map(r =>
    "ALTER ROLE " + r + " PASSWORD '" + password + "';").join("\n"));
  service(key, "auth", {
    GOTRUE_API_HOST: "0.0.0.0", GOTRUE_API_PORT: "9999", API_EXTERNAL_URL: external + "/auth/v1",
    GOTRUE_DB_DRIVER: "postgres", GOTRUE_DB_DATABASE_URL: db("supabase_auth_admin"),
    GOTRUE_SITE_URL: external, GOTRUE_JWT_SECRET: jwtSecret, GOTRUE_JWT_AUD: "authenticated",
    GOTRUE_JWT_ADMIN_ROLES: "service_role", GOTRUE_JWT_DEFAULT_GROUP_NAME: "authenticated", GOTRUE_EXTERNAL_EMAIL_ENABLED: "true",
    GOTRUE_MAILER_AUTOCONFIRM: "true", GOTRUE_DISABLE_SIGNUP: "true",
  });
  service(key, "rest", {
    PGRST_DB_URI: db("authenticator"), PGRST_DB_SCHEMA: "public", PGRST_DB_SCHEMAS: "public",
    PGRST_DB_ANON_ROLE: "anon", PGRST_JWT_SECRET: jwtSecret, PGRST_SERVER_PORT: "3000",
  });
  service(key, "storage", {
    ANON_KEY: anon, SERVICE_KEY: role, AUTH_JWT_SECRET: jwtSecret,
    DATABASE_URL: db("supabase_storage_admin"), POSTGREST_URL: "http://" + containerName(key, "rest") + ":3000",
    FILE_SIZE_LIMIT: "52428800", STORAGE_BACKEND: "file", FILE_STORAGE_BACKEND_PATH: "/var/lib/storage",
    TENANT_ID: "puente-" + key, REGION: "local", GLOBAL_S3_BUCKET: "local",
    ENABLE_IMAGE_TRANSFORMATION: "false",
  });
}
export async function startServices(key) {
  await startPlatform(key);
  const external = "http://127.0.0.1:" + projects[key].gateway;
  service(key, "gateway", {PUENTE_PROJECT:key}, [
    "--mount","type=bind,source=" + path.join(dir,"local-gateway.mjs") + ",target=/puente/gateway.mjs,readonly"],
    ["node","/puente/gateway.mjs"]);
  await waitUntil(async () => {
    try { return (await fetch(external + "/auth/v1/health")).ok && sql(key,"SELECT to_regclass('storage.objects') IS NOT NULL") === "t"; }
    catch { return false; }
  }, key + " Auth/Storage", 100);
}
export function startEdge(key) {
  const bundle = path.resolve(root, "../edge-" + key);
  if (!fs.existsSync(path.join(bundle, "index.ts"))) throw new Error("Falta el bundle local en " + bundle);
  service(key, "edge", {
    SUPABASE_URL: "http://pc-" + key + "-gateway:8000", SUPABASE_SERVICE_ROLE_KEY: jwt("service_role"),
    SUPABASE_ANON_KEY: jwt("anon"), CRON_SECRET: cronSecret,
    LIBREPAQ_URL: "http://pc-lp-gateway:8000/functions/v1/librecarga",
  }, ["--mount", "type=bind,source=" + bundle + ",target=/home/deno/main,readonly"],
    ["start","--main-service","/home/deno/main","--port","9000"]);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const keys = process.argv.slice(3);
  for (const key of keys.length ? keys : Object.keys(projects)) {
    if (process.argv[2] === "edge") startEdge(key); else await startServices(key);
  }
}
