// Precargar sólo imágenes fijadas en local-config antes de aislar los servicios.
import { execFileSync } from "node:child_process";
import { images } from "./local-config.mjs";
import { assertLocalDocker } from "./local-docker.mjs";

const scope = process.argv[2];
if (!["lc", "both"].includes(scope)) throw Error("Indica lc o both");
assertLocalDocker();
for (const service of scope === "lc" ? ["db", "auth", "rest", "storage"] : Object.keys(images)) {
  execFileSync("docker", ["pull", "--quiet", images[service]], { stdio: "inherit" });
}
