import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { verifySentrySourceMaps } from "./verify-sentry-sourcemaps.mjs";

const id = "58ad549d-05de-4916-92f6-c101e10f96ec";
const entry = "index-test.js";
const html = '<script type="module" src="/assets/index-test.js"></script>';
const js = 'const runtimeId = "sentry-dbid-' + id + '";';
const map = {
  version: 3,
  file: entry,
  debug_id: id,
  debugId: id,
  sources: ["src/main.tsx"],
  sourcesContent: ['console.log("hello");'],
  mappings: "AAAA",
};

async function fixture(t) {
  const formatted = await mkdtemp(join(tmpdir(), "verify-sentry-sourcemaps-"));
  t.after(() => rm(formatted, { recursive: true, force: true }));
  const upload = join(formatted, "upload");
  const assets = join(formatted, "assets");
  await mkdir(assets);
  await writeFile(join(formatted, "index.html"), html);
  await writeFile(join(assets, entry), js + "\n//# debugId=" + id);
  await writeFile(join(assets, entry + ".map"), JSON.stringify(map));
  const publicFiles = new Map([["/", html], ["/assets/" + entry, js]]);
  const fetcher = async url => {
    assert.equal(url.origin, "https://librecarga.com");
    const body = publicFiles.get(url.pathname);
    return new Response(body, { status: body === undefined ? 404 : 200 });
  };
  const check = (request = fetcher) => verifySentrySourceMaps(formatted, upload, request);
  return { assets, check, fetcher, publicFiles, upload };
}

test("verifies exact deployed bytes before staging only usable pairs", async t => {
  const { assets, check, publicFiles, upload } = await fixture(t);
  const worker = "parse.worker-test.js";
  await writeFile(join(assets, worker), "worker()");
  await writeFile(join(assets, worker + ".map"), JSON.stringify({
    ...map, file: worker, debug_id: undefined, debugId: undefined,
  }));
  publicFiles.set("/assets/" + worker, "worker()");
  assert.deepEqual(await check(), { verified: 2, pairs: 1 });
  assert.deepEqual(await readdir(upload), [entry, entry + ".map"]);
});

test("rejects changed production bytes even when the filename and runtime Debug ID match", async t => {
  const { check, publicFiles, upload } = await fixture(t);
  publicFiles.set("/assets/" + entry, js.replace("runtimeId", "wrongCode"));
  await assert.rejects(check(), /Published JavaScript differs/);
  await assert.rejects(readdir(upload), { code: "ENOENT" });
});

test("rejects a map with a different Debug ID", async t => {
  const { assets, check, upload } = await fixture(t);
  await writeFile(join(assets, entry + ".map"), JSON.stringify({ ...map, debug_id: "unrelated" }));
  await assert.rejects(check(), /inconsistent Debug ID/);
  await assert.rejects(readdir(upload), { code: "ENOENT" });
});

test("rejects publishing a different entry point during verification", async t => {
  const { check, fetcher, upload } = await fixture(t);
  let entryReads = 0;
  await assert.rejects(check(async url => {
    if (url.pathname === "/" && ++entryReads === 2) {
      return new Response(html.replace(entry, "index-new-release.js"));
    }
    return fetcher(url);
  }), /does not match the active Lovable deployment/);
  await assert.rejects(readdir(upload), { code: "ENOENT" });
});

test("rejects missing production chunks instead of uploading a partial set", async t => {
  const { assets, check, upload } = await fixture(t);
  await writeFile(join(assets, "missing-test.js"), "chunk()");
  await assert.rejects(check(), /missing-test\.js returned HTTP 404/);
  await assert.rejects(readdir(upload), { code: "ENOENT" });
});
