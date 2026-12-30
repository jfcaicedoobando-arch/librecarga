/**
 * Servicio: catálogo de agentes aduanales (nombre y patente) por organización.
 * Se usa en el embarque y en la carta encomienda. No se borran: se desactivan.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { unwrap, unwrapOr } from "@/lib/supabase/response";
import { registrarActividad } from "@/services/bitacora/registrar";
import { CAP_LISTA } from "@/constants/queryCaps";

export type AgenteAduanal = Tables<"agentes_aduanales">;

export interface AgenteAduanalInput {
  nombre_completo: string;
  patente: string;
  activo: boolean;
}

const COLUMNAS = "id, organization_id, nombre_completo, patente, activo, created_at, updated_at" as const;

/** Patente: exactamente 4 dígitos. */
export const patenteValida = (patente: string) => /^\d{4}$/.test(patente.trim());

function normalizar(input: AgenteAduanalInput): AgenteAduanalInput {
  return {
    nombre_completo: input.nombre_completo.trim().replace(/\s+/g, " ").toUpperCase(),
    patente: input.patente.trim(),
    activo: input.activo,
  };
}

export async function fetchAgentesAduanales(organizationId: string): Promise<AgenteAduanal[]> {
  return unwrapOr(
    supabase
      .from("agentes_aduanales")
      .select(COLUMNAS)
      .eq("organization_id", organizationId)
      .order("nombre_completo", { ascending: true })
      .order("id", { ascending: true })
      .limit(CAP_LISTA),
    [],
  );
}

export async function insertAgenteAduanal(organizationId: string, input: AgenteAduanalInput): Promise<AgenteAduanal> {
  const agente = await unwrap(
    supabase
      .from("agentes_aduanales")
      .insert({ ...normalizar(input), organization_id: organizationId })
      .select(COLUMNAS)
      .single(),
  );
  await registrarActividad({
    modulo: "catalogos",
    accion: "crear_agente_aduanal",
    entidadId: agente.id,
    entidadNombre: agente.nombre_completo,
  });
  return agente;
}

export async function updateAgenteAduanal(id: string, input: AgenteAduanalInput): Promise<AgenteAduanal> {
  const agente = await unwrap(
    supabase.from("agentes_aduanales").update(normalizar(input)).eq("id", id).select(COLUMNAS).single(),
  );
  await registrarActividad({
    modulo: "catalogos",
    accion: "editar_agente_aduanal",
    entidadId: agente.id,
    entidadNombre: agente.nombre_completo,
  });
  return agente;
}
