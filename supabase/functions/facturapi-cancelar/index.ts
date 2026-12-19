/**
 * facturapi-cancelar — Cancela un CFDI emitido en Facturapi.
 *
 * Entrada: { factura_id: string, motivo: '01'|'02'|'03'|'04', sustituye_uuid?: string, sustituida_por_factura_id?: string }
 * Motivos SAT:
 *   01 = Comprobante emitido con errores con relación
 *   02 = Comprobante emitido con errores sin relación
 *   03 = No se llevó a cabo la operación
 *   04 = Operación nominativa relacionada en una factura global
 */
import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { buildCors, handlePreflightStrict } from "../_shared/cors.ts";
import { authenticateOrRespond } from "../_shared/auth.ts";
import { wrapEdgeHandler } from "../_shared/sentry.ts";

import type { CancelacionInput } from "./helpers.ts";
import { handleDescargarAcusePdf, handleDescargarAcuseXml } from "./acuseHandlers.ts";
import { makeJson, withCors } from "../_shared/response.ts";
import { ejecutarCancelacionFactura } from "./ejecutarCancelacionFactura.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

Deno.serve(wrapEdgeHandler("facturapi-cancelar", async (req) => {
  // EF-10: endpoints con JWT usan CORS de whitelist (guía _shared/cors.ts).
  const preflight = handlePreflightStrict(req);
  if (preflight) return preflight;
  const json = makeJson(req);
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const auth = await authenticateOrRespond(req, json);
  if (auth instanceof Response) return auth;

  const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
    global: { headers: { Authorization: auth.authHeader } },
    auth: { persistSession: false },
  });
  const user = { id: auth.userId, email: auth.email ?? "" };

  const rawBody = (await req.json().catch(() => ({}))) as CancelacionInput & {
    sustituida_por_factura_id?: string;
    solo_descargar_acuse?: boolean;
    solo_descargar_acuse_pdf?: boolean;
  };

  // Modo "solo descargar acuse PDF": Facturapi expone el acuse SAT en
  // formato PDF (además del XML). Aquí lo streameamos como binario al
  // navegador sin guardarlo en BD (el XML sigue siendo la fuente de verdad).
  const cors = buildCors(req);
  if (rawBody.solo_descargar_acuse_pdf === true) {
    if (!rawBody.factura_id) return json({ error: "factura_id_required" }, 400);
    return withCors(await handleDescargarAcusePdf(supabase, user.id, rawBody.factura_id, cors, auth.adminClient), cors);
  }

  // Modo "solo descargar acuse": la factura ya se canceló antes y sólo
  // necesitamos volver a preguntarle al SAT por el acuse (útil cuando la
  // primera cancelación quedó con `acuse_cancelacion_status = 'pending'`).
  if (rawBody.solo_descargar_acuse === true) {
    if (!rawBody.factura_id) return json({ error: "factura_id_required" }, 400);
    return withCors(await handleDescargarAcuseXml(supabase, user.id, rawBody.factura_id, cors, auth.adminClient), cors);
  }

  return withCors(await ejecutarCancelacionFactura(rawBody, supabase, user, json, auth.adminClient), cors);
}));
