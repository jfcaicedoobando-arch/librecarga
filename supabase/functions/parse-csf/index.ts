import { wrapEdgeHandler } from "../_shared/sentry.ts";
import { handler } from "./handler.ts";

export { validateFile } from "./handler.ts";

Deno.serve(wrapEdgeHandler("parse-csf", handler));
