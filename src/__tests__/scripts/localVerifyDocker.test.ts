// @vitest-environment node
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const script = readFileSync("scripts/db/local-verify.sh", "utf8").replaceAll("\r", "");
const functions = script.slice(script.indexOf("pg_local_ready()"), script.indexOf("cleanup() {"));

function startDatabase(readyAfter: number) {
  return spawnSync("bash", ["-eu"], {
    encoding: "utf8",
    input: `
      ${functions}
      REUSE=0 CONTAINER=test-db PORT=55439 PG_IMAGE=test elapsed=0
      step() { :; }
      ok() { echo "ready $elapsed"; }
      fail() { echo "failed $elapsed"; }
      # The temporary database answers immediately via the container socket.
      docker() { return 0; }
      sleep() { elapsed=$((elapsed + 1)); }
      pg_isready() {
        [[ " $* " == *" -h 127.0.0.1 "* && " $* " == *" -p 55439 "* ]] && (( elapsed >= ${readyAfter} ))
      }
      pg_docker_up
    `,
  });
}

const bashAvailable = spawnSync("bash", ["--version"]).status === 0;
describe.skipIf(!bashAvailable)("PostgreSQL efímero de Docker", () => {
  it("espera el puerto publicado aunque ya responda el socket de inicialización", () => {
    const result = startDatabase(2);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout.trim()).toBe("ready 2");
  });

  it("falla si nunca se puede conectar por TCP", () => {
    const result = startDatabase(61);
    expect(result.status, result.stderr).toBe(1);
    expect(result.stdout.trim()).toBe("failed 60");
  });
});
