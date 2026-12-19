import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { TIPOS_IVA_SAT } from "@/lib/financial/tipoIvaSat";
import { bloquesFiscalesProformaSchema } from "../domain/proformaFiscal";

const importe = z.number().finite().nullable();
const texto = z.string().nullable();
const concepto = z.object({
  id: z.string().min(1),
  descripcion: texto,
  cantidad: importe,
  precio_unitario: importe,
  importe,
  moneda: texto,
  tipo_iva: z.enum(TIPOS_IVA_SAT).nullish(),
  tasa_iva_aplicada: importe.optional(),
  aplica_iva: z.boolean().nullish(),
});

const identidad = z.object({ id: z.string().min(1), numero: texto });
const proformaActiva = identidad.extend({
  cliente_nombre: texto,
  expediente: texto,
  moneda: texto, subtotal: importe, iva: importe, total: importe,
  subtotal_mxn: importe, iva_mxn: importe, total_mxn: importe,
  subtotal_usd: importe, iva_usd: importe, total_usd: importe,
  totales_fiscales: bloquesFiscalesProformaSchema.min(1).nullish(),
  estado_cliente: z.enum(["pendiente", "aceptada", "rechazada"]),
  aceptada_at: texto, rechazada_at: texto, motivo_rechazo: texto,
  created_at: z.string(), token_expira_at: texto,
});

const inactivo = <T extends "expirado" | "respondida" | "cancelada">(estado: T) =>
  z.object({ estado_link: z.literal(estado), proforma: identidad, conceptos: z.tuple([]) });
const respuesta = z.discriminatedUnion("estado_link", [
  z.object({ estado_link: z.literal("activo"), proforma: proformaActiva, conceptos: z.array(concepto) }),
  // BL-11: el RPC únicamente incluye id y número cuando el enlace ya no está vigente.
  inactivo("expirado"), inactivo("respondida"), inactivo("cancelada"),
]);
export type PortalProformaData = z.infer<typeof proformaActiva>;
export type PortalProformaConcepto = z.infer<typeof concepto>;
export type EstadoLink = z.infer<typeof respuesta>["estado_link"];
export type PortalProformaResponse = z.infer<typeof respuesta> |
  { estado_link: "token_invalido"; proforma: null; conceptos: [] };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_INVALIDO: PortalProformaResponse = { estado_link: "token_invalido", proforma: null, conceptos: [] };

export async function fetchPortalProforma(token: string): Promise<PortalProformaResponse> {
  const limpio = token.trim();
  if (!UUID_RE.test(limpio)) return TOKEN_INVALIDO;
  const { data, error } = await supabase.rpc("portal_obtener_proforma_por_token", { p_token: limpio });
  if (error) {
    if ((error as { code?: string }).code === "22P02") return TOKEN_INVALIDO;
    throw new Error(error.message);
  }
  if (z.object({ error: z.literal("token_invalido") }).safeParse(data).success) {
    return TOKEN_INVALIDO;
  }
  const parsed = respuesta.safeParse(data);
  if (!parsed.success) throw new Error("La respuesta de la proforma no está completa. Vuelve a consultarla.");
  return parsed.data;
}

export async function responderPortalProforma(
  token: string,
  respuesta: "aceptada" | "rechazada",
  motivo = "",
): Promise<{ id: string; estado_cliente: string; respondida_at: string }> {
  const { data, error } = await supabase.rpc("portal_responder_por_token", {
    p_token: token, p_respuesta: respuesta, p_motivo: motivo,
  });
  if (error) throw new Error(error.message);
  const result = z.object({
    id: z.string().min(1), estado_cliente: z.literal(respuesta), respondida_at: z.string().min(1),
  }).safeParse(data);
  if (!result.success) throw new Error("No se pudo confirmar la respuesta. Recarga la proforma para revisar su estado.");
  return result.data;
}
