// Precargar sólo imágenes fijadas en local-config antes de aislar los servicios.
import { pullImage, pullImages } from "../ci/pull-image.mjs";
import { images } from "./local-config.mjs";
import { assertLocalDocker } from "./local-docker.mjs";

const scope = process.argv[2];
if (!["lc", "both"].includes(scope)) throw Error("Indica lc o both");
assertLocalDocker();
if (scope === "both") await pullImages(images);
else for (const service of ["db", "auth", "rest", "storage"]) await pullImage(images[service]);
