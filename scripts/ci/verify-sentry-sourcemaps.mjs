import { copyFile, mkdir, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const productionUrl = "https://librecarga.com/";
const jsAsset = /^[a-z0-9_.-]+\.js$/i;
const debugId = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const runtimeDebugId = new RegExp("sentry-dbid-(" + debugId + ")", "i");
const finalDebugComment = new RegExp("\\r?\\n//# debugId=(" + debugId + ")\\r?\\n?$", "i");

function appEntry(html) {
  const match = /<script\b[^>]*\bsrc=["']\/assets\/([^"']+)["']/i.exec(html);
  return match && jsAsset.test(match[1]) ? match[1] : null;
}

function sameExecutableCode(local, published, id) {
  if (local.equals(published)) return true;
  // With hidden maps the plugin appends this comment. Lovable's map-free build
  // still carries the runtime ID. Removing only this suffix preserves every frame position.
  const comment = finalDebugComment.exec(local.toString("utf8"));
  return Boolean(comment && comment[1] === id &&
    local.subarray(0, -Buffer.byteLength(comment[0])).equals(published));
}

function mapIsUploadable(map, name, id) {
  if (map.version !== 3 || map.file !== name || !Array.isArray(map.sources) ||
      typeof map.mappings !== "string") {
    throw new Error("Invalid source map for " + name);
  }
  if (map.sources.length === 0 && map.mappings === "") return false;
  // Vite builds workers separately. A worker lacking the runtime ID cannot be
  // matched by a Debug ID and is left out of the upload.
  if (/\.worker-[\w-]+\.js$/.test(name) && !id && !map.debug_id && !map.debugId) return false;
  if (!id || (map.debug_id ?? map.debugId) !== id ||
      (map.debugId !== undefined && map.debugId !== id) ||
      !map.mappings || !map.sourcesContent?.some(source => typeof source === "string")) {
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
  const entry = appEntry(await readFile(join(buildDir, "index.html"), "utf8"));
  async function verifyEntry() {
    if (!entry || entry !== appEntry((await readPublished("/")).toString("utf8"))) {
      throw new Error("The built entry point does not match the active Lovable deployment");
    }
  }
  await verifyEntry();

  const files = new Set(await readdir(assetsDir));
  const scripts = [...files].filter(name => jsAsset.test(name));
  const uploadable = [];
  async function verifyAsset(name) {
    const [local, remote] = await Promise.all([
      readFile(join(assetsDir, name)),
      readPublished("/assets/" + name),
    ]);
    const id = runtimeDebugId.exec(local.toString("utf8"))?.[1];
    if (!sameExecutableCode(local, remote, id)) {
      throw new Error("Published JavaScript differs from the build: " + name);
    }

    if (!files.has(name + ".map")) return;
    const rawMap = await readFile(join(assetsDir, name + ".map"), "utf8");
    if (mapIsUploadable(JSON.parse(rawMap), name, id)) uploadable.push(name);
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
