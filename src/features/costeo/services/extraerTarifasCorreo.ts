import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { CorreoDescargado } from "../tarifario/correo/parsearCorreoTarifas";
import type { ProveedorCorreo } from "../tarifario/correo/proveedoresCorreo";

export type CorreoTarifas = CorreoDescargado & { proveedor: ProveedorCorreo };

const respuestaSchema = z.object({
  correos: z.array(z.object({
    proveedor: z.enum(["longsail", "golden", "oriental", "rainbow"]),
    asunto: z.string(),
    fecha: z.string(),
    textoPlano: z.string(),
    xlsxBase64: z.string().nullable(),
    xlsxNombre: z.string().nullable(),
    error: z.string().optional(),
  })),
});

const rechazoSchema = z.object({
  error: z.string().optional(),
  message: z.string().optional(),
});

/** Recupera el motivo seguro que la función devuelve en el cuerpo del rechazo. */
async function leerMotivoRechazo(error: unknown): Promise<string | null> {
  if (!error || typeof error !== "object" || !("context" in error)) return null;
  const context = (error as { context?: unknown }).context;
  if (!(context instanceof Response)) return null;
  const cuerpo: unknown = await context.clone().json().catch(() => null);
  const rechazo = rechazoSchema.safeParse(cuerpo);
  if (!rechazo.success) return null;
  return rechazo.data.error?.trim() || rechazo.data.message?.trim() || null;
}

/** Valida el contrato de Edge antes de entregar los correos al parser. */
export async function extraerTarifasCorreo(organizationId: string): Promise<CorreoTarifas[]> {
  if (!organizationId.trim()) throw new Error("Falta la organización");
  const { data, error } = await supabase.functions.invoke<unknown>("extraer-tarifas-correo", {
    body: { organizationId },
  });
  if (error) {
    const motivo = await leerMotivoRechazo(error);
    if (motivo) throw new Error(motivo);
    throw error;
  }
  const respuesta = respuestaSchema.safeParse(data);
  if (!respuesta.success) throw new Error("El servicio de extracción devolvió una respuesta inválida");
  return respuesta.data.correos;
}
