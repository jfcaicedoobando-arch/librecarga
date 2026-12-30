import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { authorizedCron } from "./cronAuth.ts";

const requestHeaders = (value: string) => new Headers({ "X-Cron-Secret": value });
const scoped = "lp1_" + "a1b2".repeat(16);

Deno.test("LibrePaq conserva la clave general y rechaza entradas inválidas antes del RPC", async () => {
  const unused = () => Promise.reject(new Error("Consulta innecesaria"));
  assert(await authorizedCron(requestHeaders("prueba"), "prueba", unused));
  assert.equal(await authorizedCron(new Headers(), undefined, unused), false);
  for (const value of ["", "otra", "b".repeat(64), scoped.toUpperCase(), scoped.slice(1), scoped + "0"]) {
    assert.equal(await authorizedCron(requestHeaders(value), "prueba", unused), false);
  }
});

Deno.test("LibrePaq envía exclusivamente la huella del encabezado y exige true del servidor", async () => {
  const expected = createHash("sha256").update(scoped).digest("hex");
  const headers = requestHeaders(scoped);
  assert(await authorizedCron(headers, "prueba", (digest) => Promise.resolve(digest === expected)));
  assert(await authorizedCron(headers, undefined, (digest) => Promise.resolve(digest === expected)));
  for (const response of [false, null, undefined, "true", {}, 1]) {
    assert.equal(await authorizedCron(headers, "prueba", () => Promise.resolve(response)), false);
  }
  await assert.rejects(() => authorizedCron(headers, "prueba", () => Promise.reject(new Error("sin conexión"))));
});
