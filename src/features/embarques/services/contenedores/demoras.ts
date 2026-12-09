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
  const { error } = await supabase
    .from("embarque_contenedores")
    .update(patch)
    .eq("id", id);
  if (error) throw error;
}
