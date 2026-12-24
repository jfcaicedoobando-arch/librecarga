import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const productionUrl = "https://librecarga.com/";
const jsAsset = /^[a-z0-9_.-]+\.js$/i;
const workerEntry = /\.worker-[\w-]+\.js$/;
const debugId = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const runtimeDebugId = new RegExp("sentry-dbid-(" + debugId + ")", "i");
const finalDebugComment = new RegExp("\\r?\\n//# debugId=(" + debugId + ")\\r?\\n?$", "i");

function appEntry(html) {
  const match = /<script\b[^>]*\bsrc=["']\/assets\/([^"']+)["']/i.exec(html);
  return match && jsAsset.test(match[1]) ? match[1] : null;
}

// The existing CI Bun runtime supplies a JS lexer without executing the bundles.
async function scanBuiltImports() {
  const scan = new Bun.Transpiler({ loader: "js" });
  const files = await Bun.stdin.json();
  const imports = {};
  for (const file of files) {
    imports[file] = scan.scanImports(await Bun.file(file).text()).map(({ path }) => path);
  }
  console.log(JSON.stringify(imports));
}

function assetReferences(text) {
  return Array.from(text.matchAll(/["'`](?:\/assets\/|assets\/|\.\/)([\w.-]+\.js)["'`]/g), ([, name]) => name);
}

function reachableFrom(roots, edges) {
  const reached = new Set(roots);
  for (const name of reached) {
    for (const dependency of edges.get(name) ?? []) reached.add(dependency);
  }
  return reached;
}

async function workerOnlyAssets(assetsDir, scripts, html) {
  const scriptNames = new Set(scripts);
  const scanned = JSON.parse(execFileSync("bun", ["--eval", `await (${scanBuiltImports.toString()})()`], {
    cwd: assetsDir,
    input: JSON.stringify(scripts),
    encoding: "utf8",
    timeout: 60_000,
    maxBuffer: 8 * 1024 * 1024,
  }));
  const imports = new Map(scripts.map(name => [name, scanned[name]
    .filter(specifier => specifier.startsWith("./") || specifier.startsWith("/assets/"))
    .map(specifier => specifier.slice(specifier.lastIndexOf("/") + 1))
    .filter(dependency => scriptNames.has(dependency))]));
  const workers = reachableFrom(scripts.filter(name => workerEntry.test(name)), imports);

  // Treat every other chunk as application code, including additional HTML and
  // preload references. A Worker constructor is the worker's entry, not a
  // browser import of that module. Direct imports of it still mark it shared.
  const applicationEdges = new Map();
  const workerConstructor = /\bnew\s+(?:Shared)?Worker\s*\(\s*(?:new\s+URL\s*\(\s*)?["'`](?:\/assets\/|assets\/|\.\/)[\w.-]+\.worker-[\w-]+\.js["'`]/g;
  for (const name of scripts) {
    const source = await readFile(join(assetsDir, name), "utf8");
    const references = assetReferences(source.replace(workerConstructor, ""));
    applicationEdges.set(name, [...imports.get(name), ...references.filter(reference => scriptNames.has(reference))]);
  }
  const application = reachableFrom([
    ...scripts.filter(name => !workers.has(name)),
    ...assetReferences(html).filter(name => scriptNames.has(name)),
  ], applicationEdges);
  return new Set([...workers].filter(name => !application.has(name)));
}

function sameExecutableCode(local, published, id) {
  if (local.equals(published)) return true;
  // With hidden maps the plugin appends this comment. Lovable's map-free build
  // still carries the runtime ID. Removing only this suffix preserves every frame position.
  const comment = finalDebugComment.exec(local.toString("utf8"));
  return Boolean(comment && comment[1] === id &&
    local.subarray(0, -Buffer.byteLength(comment[0])).equals(published));
}

function mapIsUploadable(map, name, id, workerOnly) {
  if (map.version !== 3 || map.file !== name || !Array.isArray(map.sources) ||
      typeof map.mappings !== "string") {
    throw new Error("Invalid source map for " + name);
  }
  if (map.sources.length === 0 && map.mappings === "") return false;
  // Worker-only chunks without Debug IDs still undergo byte and map shape
  // checks. They cannot be associated with a Sentry event by Debug ID.
  const hasSources = map.mappings && map.sources.length > 0 &&
    Array.isArray(map.sourcesContent) && map.sourcesContent.some(source => typeof source === "string");
  if (hasSources && workerOnly && !id && map.debug_id === undefined && map.debugId === undefined) return false;
  if (!id || (map.debug_id ?? map.debugId) !== id ||
      (map.debugId !== undefined && map.debugId !== id) ||
      !hasSources) {
    throw new Error("Missing sources or inconsistent Debug ID for " + name);
  }
  return true;
}

export async function verifySentrySourceMaps(buildDir, uploadDir, fetcher = fetch) {
  async function readPublished(path) {
    const response = await fetcher(new URL(path, productionUrl), {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      throw new Error("Production asset " + path + " returned HTTP " + response.status);
    }
    return Buffer.from(await response.arrayBuffer());
  }

  const assetsDir = join(buildDir, "assets");
  const html = await readFile(join(buildDir, "index.html"), "utf8");
  const entry = appEntry(html);
  async function verifyEntry() {
    if (!entry || entry !== appEntry((await readPublished("/")).toString("utf8"))) {
      throw new Error("The built entry point does not match the active Lovable deployment");
    }
  }
  await verifyEntry();

  const files = new Set(await readdir(assetsDir));
  const scripts = [...files].filter(name => jsAsset.test(name));
  const workerOnly = await workerOnlyAssets(assetsDir, scripts, html);
  const uploadable = [];
  async function verifyAsset(name) {
    const [local, remote] = await Promise.all([
      readFile(join(assetsDir, name)),
      readPublished("/assets/" + name),
    ]);
    const source = local.toString("utf8");
    const id = runtimeDebugId.exec(source)?.[1];
    if (!sameExecutableCode(local, remote, id)) {
      throw new Error("Published JavaScript differs from the build: " + name);
    }

    if (!files.has(name + ".map")) return;
    const rawMap = await readFile(join(assetsDir, name + ".map"), "utf8");
    const footerId = finalDebugComment.exec(source)?.[1];
    if (footerId && footerId !== id) throw new Error("Inconsistent JavaScript Debug ID for " + name);
    if (mapIsUploadable(JSON.parse(rawMap), name, id, workerOnly.has(name))) uploadable.push(name);
  }
  // Bound CDN requests and memory used to parse source content.
  for (let index = 0; index < scripts.length; index += 8) {
    await Promise.all(scripts.slice(index, index + 8).map(verifyAsset));
  }
  if (!uploadable.includes(entry)) {
    throw new Error("No uploadable source map for the production entry point");
  }
  await verifyEntry();

  // The uploader sees only verified pairs. Nothing here is a deployable build.
  await mkdir(uploadDir);
  for (const name of uploadable) {
    await copyFile(join(assetsDir, name), join(uploadDir, name));
    await copyFile(join(assetsDir, name + ".map"), join(uploadDir, name + ".map"));
  }
  return { verified: scripts.length, pairs: uploadable.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [buildDir, uploadDir] = process.argv.slice(2);
  if (!buildDir || !uploadDir) throw new Error("Specify the build and private upload directories");
  const result = await verifySentrySourceMaps(buildDir, uploadDir);
  console.log("Verified " + result.verified + " production scripts and prepared " +
    result.pairs + " JavaScript and source map pairs for Sentry.");
}
