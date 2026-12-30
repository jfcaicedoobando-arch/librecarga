import { paq } from "../local-docker.mjs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const client = await import(pathToFileURL(resolve(paq, "scripts/mcp/lectura.mjs")));
export const { compararAuditorias, explicarCaso } = client;
