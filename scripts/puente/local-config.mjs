import { createHmac } from "node:crypto";

// Identidades estrictamente sintéticas del entorno Docker de pruebas.
export const password = "Puente-Contable-Solo-Local-10382";
export const jwtSecret = "puente-contable-local-solo-pruebas-firma-v1-2026";
export function jwt(role, sub) {
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const body = b64({ alg: "HS256", typ: "JWT" }) + "." +
    b64({ role, iss: "supabase-demo", iat: 1720000000, exp: 2140000000, ...(sub ? { sub } : {}) });
  return body + "." + createHmac("sha256", jwtSecret).update(body).digest("base64url");
}
export const projects = { lc: { gateway: 58431, pg: 58432 }, lp: { gateway: 58441, pg: 58442 } };
export const images = {
  db: "public.ecr.aws/supabase/postgres:17.12.0.002",
  auth: "public.ecr.aws/supabase/gotrue:v2.198.0",
  rest: "public.ecr.aws/supabase/postgrest:v16.6",
  storage: "public.ecr.aws/supabase/storage-api:v1.98.8",
  edge: "public.ecr.aws/supabase/edge-runtime:v1.81.0",
  gateway: "node:26.13.0-bookworm-slim",
};
