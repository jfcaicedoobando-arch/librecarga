/** Input: masked ledger projected to year-ledger.sql, via stdin. No remote connection or raw XML. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertLocalDocker, docker, net, sql } from "./local-docker.mjs";

assertLocalDocker();
assert.equal(docker(["network", "inspect", "--format", "{{.Internal}}", net]).stdout.trim(), "true");
assert.equal(sql("lp", "SELECT to_regclass('puente_test.migrations') IS NOT NULL"), "t");
const data = JSON.parse(readFileSync(0, "utf8"));
for (const key of ["docs", "journals", "lines"]) assert.ok(Array.isArray(data[key]) && data[key].length);
const statement = readFileSync(new URL("./year-ledger.sql", import.meta.url), "utf8");
const json = JSON.stringify(data);
assert.ok(!json.includes("$json$") && !json.includes("<") && !json.includes("\\"));
const result = sql("lp", statement.replace("MASKED_LEDGER", () => json));
console.log("Documentos, pólizas y partidas de entrada", data.docs.length, data.journals.length, data.lines.length);
console.log(result);
