/**
 * Helpers puros de `notificar-respuesta-cotizacion`. Extraídos para mantener
 * la complejidad ciclomática del handler ≤ 16 (ESLint).
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { buildCors } from "../_shared/cors.ts";
import { enviarEmailPlantilla } from "../_shared/enviarEmailPlantilla.ts";
import { esUuid } from "../_shared/uuid.ts";

const MAX_COMENTARIO_LEN = 500;

export interface ReqBody {
  cotizacion_id: string;
  estado: "Aceptada" | "Rechazada";
  comentario?: string;
}

export interface ParsedInput {
  cotizacionId: string;
  estado: "Aceptada" | "Rechazada";
  comentario?: string;
}

export function jsonResponse(
  body: unknown,
  status = 200,
  cors?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...(cors ?? {}), "Content-Type": "application/json" },
  });
}

export function badRequest(
  message: string,
  status = 400,
  cors?: Record<string, string>,
): Response {
  return jsonResponse({ error: message }, status, cors);
}

export function corsForReq(req: Request): Record<string, string> {
  return buildCors(req);
}

export function parseInput(body: unknown): ParsedInput | { error: string } {
  const b = (body ?? {}) as Partial<ReqBody>;
  const cotizacionId = b.cotizacion_id;
  const estado = b.estado;
  const rawComentario = typeof b.comentario === "string" ? b.comentario.trim() : "";
  if (rawComentario.length > MAX_COMENTARIO_LEN) {
    return { error: `El comentario no debe superar ${MAX_COMENTARIO_LEN} caracteres` };
  }
  const comentario = rawComentario || undefined;
  if (!cotizacionId || typeof cotizacionId !== "string" || !esUuid(cotizacionId)) {
    return { error: "cotizacion_id inválido" };
  }
  if (estado !== "Aceptada" && estado !== "Rechazada") {
    return { error: "estado inválido" };
  }
  return { cotizacionId, estado, comentario };
}

export interface Recipient {
  user_id: string;
  email: string;
}



export interface SendArgs {
  invoker: SupabaseClient;
  recipients: Recipient[];
  cotizacionId: string;
  estado: "Aceptada" | "Rechazada";
  comentario: string | undefined;
  folio: string;
  cliente: string;
  enlace: string;
}

export async function sendToRecipients(args: SendArgs) {
  let sent = 0;
  const failures: Array<{ email: string; error: string }> = [];
  for (const r of args.recipients) {
    const idempotencyKey = `cotizacion-respuesta-${args.cotizacionId}-${args.estado}-${r.user_id}`;
    const envio = await enviarEmailPlantilla(args.invoker, {
      templateName: "cotizacion-respuesta",
      recipientEmail: r.email,
      idempotencyKey,
      templateData: {
        folio: args.folio,
        cliente: args.cliente,
        estado: args.estado,
        comentario: args.comentario,
        enlace: args.enlace,
      },
    });
    if (!envio.ok) {
      console.error("notificar-respuesta-cotizacion send failed", {
        cotizacion_id: args.cotizacionId,
        user_id: r.user_id,
        error: envio.error ?? "Error al enviar correo",
      });
      failures.push({ email: r.email, error: envio.error ?? "Error al enviar correo" });
    } else {
      sent += 1;
    }
  }
  return { sent, failed: failures.length };
}
