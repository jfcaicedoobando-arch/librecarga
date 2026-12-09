import { wrapEdgeHandler } from "../_shared/sentry.ts";
import { handler } from "./handler.ts";

Deno.serve(wrapEdgeHandler("auditoria-explicar-hallazgo", handler));
