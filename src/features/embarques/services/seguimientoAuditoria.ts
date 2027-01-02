import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";

export const estadoSeguimientoAuditoria = z.enum(["pendiente", "revisado", "retenido_legal"]);
export type EstadoSeguimientoAuditoria = z.infer<typeof estadoSeguimientoAuditoria>;

const seguimiento = z.object({
  estado: estadoSeguimientoAuditoria,
  revision: z.uuid().nullable(),
  motivo: z.string().nullable(),
});

export interface CambioSeguimientoAuditoria {
  estado: EstadoSeguimientoAuditoria;
  motivo: string;
  revision: string | null;
}

type Argumentos = {
  p_embarque: string;
  p_estado?: EstadoSeguimientoAuditoria;
  p_motivo?: string;
  p_revision?: string | null;
};
type Contrato = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    // El contrato local manda: la revisión admite null (primer registro) y el tipo generado no lo expresa.
    Functions: Omit<Database["public"]["Functions"], "seguimiento_auditoria_embarque"> & {
      seguimiento_auditoria_embarque: { Args: Argumentos; Returns: Json };
    };
  };
};
const cliente = z.custom<SupabaseClient<Contrato>>(valor => valor === supabase && typeof supabase.rpc === "function");

export async function consultarSeguimientoAuditoria(embarque: string, cambio?: CambioSeguimientoAuditoria) {
  const args: Argumentos = cambio
    ? { p_embarque: embarque, p_estado: cambio.estado, p_motivo: cambio.motivo, p_revision: cambio.revision }
    : { p_embarque: embarque };
  const { data, error } = await cliente.parse(supabase).rpc("seguimiento_auditoria_embarque", args);
  if (error) throw error;
  return seguimiento.parse(data);
}
