/**
 * Servicio de actualización de demoras por contenedor.
 * Encapsula la mutación directa que antes vivía en `TabDemoras.tsx`.
 */
import { supabase } from "@/integrations/supabase/client";

export interface DemorasContenedorPatch {
  fecha_descarga?: string | null;
  fecha_devolucion?: string | null;
  dias_libres_override?: number | null;
}

export async function actualizarDemorasContenedor(
  id: string,
  patch: DemorasContenedorPatch,
): Promise<void> {
  const { data, error } = await supabase
    .from("embarque_contenedores")
    .update(patch)
    .eq("id", id)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("El contenedor ya no existe o fue eliminado.");
}
