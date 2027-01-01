import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";

const operacion = z.enum(["vincular", "reaprobar", "cerrar", "atribuir_nc", "capturar_nacional", "aprobar_inicial", "aplicar_remanente"]);
export type OperacionMcp = z.infer<typeof operacion>;
const opciones = z.object({
  disponibles: z.array(operacion), permisos: z.array(operacion), revision: z.uuid().nullable(),
});
export type OpcionesOperaciones = z.infer<typeof opciones>;

// El primer cambio lleva una revisión nula. Una conexión renovada tiene su propia revisión.
type Contrato = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: {
      configurar_operaciones_mcp: {
        Args: { p_acceso: string; p_permisos: OperacionMcp[] | null; p_revision: string | null };
        Returns: Json;
      };
    };
  };
};
const cliente = z.custom<SupabaseClient<Contrato>>(v => v === supabase && typeof supabase.rpc === "function");

export async function operacionesMcp(acceso: string, cambio?: { actual: OpcionesOperaciones; elegidos: OperacionMcp[] }) {
  const scope = captureAuthDataScope();
  const elegidos = cambio?.elegidos ?? null;
  if (cambio && cambio.elegidos.some(x => !cambio.actual.disponibles.includes(x))) throw Error("Permiso inválido");
  scope.assertCurrent();
  const { data, error } = await cliente.parse(supabase).rpc("configurar_operaciones_mcp", {
    p_acceso: z.uuid().parse(acceso), p_permisos: elegidos, p_revision: cambio?.actual.revision ?? null,
  });
  scope.assertCurrent();
  if (error) throw Error("Actualiza los permisos de esta conexión.");
  const resultado = opciones.parse(data);
  if (elegidos && (resultado.permisos.length !== elegidos.length || elegidos.some(x => !resultado.permisos.includes(x)))) {
    throw Error("No se pudo comprobar el cambio.");
  }
  return resultado;
}
