import type { Tables } from "@/integrations/supabase/types";

// Relaciones opcionales para conservar la solicitud aunque la oportunidad ya no sea visible.
export const OPORTUNIDAD_PRICING = "oportunidad:crm_oportunidades!crm_solicitudes_pricing_oportunidad_id_fkey(id, organization_id, deleted_at, etapa:crm_etapas_pipeline!crm_oportunidades_etapa_id_fkey(organization_id, tipo, activa, deleted_at))";

export type OportunidadPricing = Pick<Tables<"crm_oportunidades">, "id" | "organization_id" | "deleted_at"> & {
  etapa: Pick<Tables<"crm_etapas_pipeline">, "organization_id" | "tipo" | "activa" | "deleted_at"> | null;
};

export const AVISO_OPORTUNIDAD_PRICING = "Para cotizar, la oportunidad debe estar disponible y en una etapa abierta y activa. Revisa su estado en CRM.";

export function oportunidadCotizable(s: {
  organization_id: string;
  oportunidad_id: string | null;
  oportunidad?: OportunidadPricing | null;
}): boolean {
  if (!s.oportunidad_id) return true;
  const op = s.oportunidad;
  return op?.id === s.oportunidad_id && op.organization_id === s.organization_id && op.deleted_at === null
    && op.etapa?.organization_id === s.organization_id && op.etapa.deleted_at === null
    && op.etapa.activa && op.etapa.tipo === "abierta";
}
