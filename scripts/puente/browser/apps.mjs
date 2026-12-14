import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
import { jwt, projects } from "../local-config.mjs";
import { assertLocalDocker, docker, net, paq, root } from "../local-docker.mjs";

export const out = path.join(root, "test-results", "puente-browser");
export const ports = { lc: 58531, lp: 58541 };
export const url = (key) => "http://" + key + ".localhost:" + ports[key];
export function checkNetwork() {
  assertLocalDocker();
  assert.equal(docker(["network", "inspect", "--format", "{{.Internal}}", net]).stdout.trim(), "true");
  for (const key of ["lc", "lp"]) {
    const networks = docker([
      "container",
      "inspect",
      "--format",
      "{{json .NetworkSettings.Networks}}",
      "pc-" + key + "-gateway",
    ]).stdout;
    assert.deepEqual(Object.keys(JSON.parse(networks)), [net]);
  }
}
export function build(key) {
  assert.ok(["lc", "lp"].includes(key));
  const target = path.join(out, key);
  fs.mkdirSync(target, { recursive: true });
  const isLC = key === "lc";
  const env = {
    ...process.env,
    VITE_SUPABASE_URL: url(key),
    VITE_SUPABASE_PROJECT_ID: key,
    VITE_SUPABASE_ANON_KEY: jwt("anon"),
    VITE_SUPABASE_PUBLISHABLE_KEY: jwt("anon"),
    SUPABASE_URL: url(key),
    VITE_SENTRY_DSN: "",
    SENTRY_AUTH_TOKEN: "",
    BUILD_SOURCEMAPS: "false",
    VITE_CONFIG_NATIVE_IGNORE_WARNING: "true",
  };
  const args = isLC ? ["node_modules/vite/bin/vite.js"] : ["--bun", "vite"];
  const proc = spawnSync(isLC ? process.execPath : "bun", [
    ...args,
    "build",
    "--mode",
    "puente",
    "--outDir",
    target,
  ], { cwd: isLC ? root : paq, env, windowsHide: true, stdio: "inherit" });
  assert.equal(proc.status, 0, "Error al compilar " + key);
  fs.writeFileSync(path.join(target, "puente-local.json"), JSON.stringify({ origin: url(key) }));
}
const types = {
  ".js": "text/javascript",
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".json": "application/json",
};
export async function startRoles() {
  const bundle = spawnSync("bun", ["run", "scripts/puente/browser/roles.ts"], {
    cwd: root,
    windowsHide: true,
    stdio: "inherit",
  });
  assert.equal(bundle.status, 0);
  const deno = spawn(process.env.PUENTE_DENO || "deno", [
    "run",
    "--no-config",
    "--cached-only",
    "--no-prompt",
    "--allow-env",
    "--allow-net=127.0.0.1:58542,127.0.0.1:58441",
    path.join(out, "roles.mjs"),
  ], {
    windowsHide: true,
    stdio: ["ignore", "ignore", "pipe"],
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      TEMP: process.env.TEMP,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      SUPABASE_URL: "http://127.0.0.1:58441",
      SUPABASE_SERVICE_ROLE_KEY: jwt("service_role"),
    },
  });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("Sin respuesta de la función de permisos")), 15000);
      deno.once("error", reject);
      deno.once("exit", () => {
        clearTimeout(timer);
        reject(Error("No se inició la función de permisos"));
      });
      deno.stderr.on("data", (chunk) => {
        if (String(chunk).includes("Listening on")) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
    return () => deno.kill();
  } catch (err) {
    deno.kill();
    throw err;
  }
}
export async function serve(key) {
  const folder = path.join(out, key);
  assert.equal(JSON.parse(fs.readFileSync(path.join(folder, "puente-local.json"), "utf8")).origin, url(key));
  const server = http.createServer((req, res) => {
    if (req.headers.host !== key + ".localhost:" + ports[key]) {
      res.writeHead(403).end();
      return;
    }
    const route = new URL(req.url, url(key));
    if (route.origin !== url(key)) {
      res.writeHead(400).end();
      return;
    }
    if (/^\/(auth|rest|storage|functions)\/v1(\/|$)/.test(route.pathname)) {
      const roles = key === "lp" && route.pathname === "/functions/v1/workspace-invites";
      const target = http.request({
        host: "127.0.0.1",
        port: roles ? 58542 : projects[key].gateway,
        method: req.method,
        path: route.pathname + route.search,
        headers: req.headers,
      }, (r) => {
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      });
      target.on("error", () => res.writeHead(502).end());
      req.pipe(target);
      return;
    }
    if (req.method !== "GET" || route.pathname.startsWith("/api/")) {
      res.writeHead(404).end();
      return;
    }
    let file = path.resolve(folder, "." + route.pathname);
    if (!file.startsWith(folder + path.sep) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
      file = path.join(folder, "index.html");
    }
    res.setHeader("Content-Type", types[path.extname(file)] || "application/octet-stream");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self' data: blob: 'unsafe-inline' 'unsafe-eval'; connect-src 'self' data: blob:; frame-src 'self' blob:; form-action 'self'",
    );
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(ports[key], "127.0.0.1", resolve)
  );
  return () => {
    server.closeAllConnections();
    server.close();
  };
}
if (process.argv[2] === "--build") {
  checkNetwork();
  for (const key of process.argv.slice(3)) build(key);
}
