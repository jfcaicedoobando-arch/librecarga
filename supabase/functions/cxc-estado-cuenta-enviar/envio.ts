import type { SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";
import type { enviarEmailPlantilla } from "../_shared/enviarEmailPlantilla.ts";
import type { EstadoCuentaInput } from "./bodySchema.ts";

export async function messageIdEstadoCuenta(
  input: EstadoCuentaInput,
  destinatario: string,
  templateData: Record<string, unknown>,
): Promise<string> {
  // Clientes anteriores sin solicitud_id distinguen los cambios en el contenido del correo.
  const identidad = JSON.stringify([
    input.cliente_id, input.fecha_desde ?? null, input.fecha_hasta ?? null,
    destinatario.toLowerCase(), input.solicitud_id ?? templateData,
  ]);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identidad)));
  return "estado-cuenta-" + [...digest].map(b => b.toString(16).padStart(2, "0")).join("");
}

export async function sendEstadoCuenta(
  admin: SupabaseClient,
  destinatario: string,
  templateData: Record<string, unknown>,
  messageId: string,
  enviar: typeof enviarEmailPlantilla,
): Promise<"enviado" | "ya_enviado"> {
  const { data, error } = await admin.from("email_send_log").select("status")
    .eq("message_id", messageId).eq("status", "sent").limit(1).maybeSingle();
  if (error) throw error;
  if (data) return "ya_enviado";
  const resultado = await enviar(admin, {
    templateName: "estado-cuenta-cliente",
    recipientEmail: destinatario,
    messageId,
    idempotencyKey: messageId,
    templateData,
  });
  if (!resultado.ok) throw new Error(`Error al enviar correo: ${resultado.error ?? "desconocido"}`);
  return "enviado";
}
