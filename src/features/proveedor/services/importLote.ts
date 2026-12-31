import { supabase } from "@/integrations/supabase/client";
import type { Tables, TablesInsert } from "@/integrations/supabase/types";
import { IMPORT_LOTE_TAMANO } from "@/lib/csv/importLimits";
import { enTrozos, type ResultadoImportLote } from "@/lib/csv/dedupeImportLote";
import { getErrorMessage } from "@/lib/errors";
import { prepararImportacion } from "@/services/importarContrapartes";
import { insertProveedor } from "./proveedoresCrud";

type Proveedor = Tables<"proveedores">;

async function insertarLote(
  lote: TablesInsert<"proveedores">[],
  yaInsertados: number,
  total: number,
  confirmarAltas: (altas: Proveedor[]) => void,
): Promise<void> {
  const { data, error } = await supabase.from("proveedores").insert(lote).select();
  if (!error) {
    confirmarAltas(data ?? []);
    return;
  }
  // 23505 = unique_violation (proveedores_org_rfc_unique): reintento fila a fila
  // para que el error identifique al proveedor duplicado.
  if ((error as { code?: string }).code === "23505") {
    // Cada alta queda confirmada antes de intentar la siguiente. Si ésta
    // falla, el progreso previo se conserva y el error original se propaga.
    for (const p of lote) confirmarAltas([await insertProveedor(p)]);
    return;
  }
  throw new Error(
    `Se importaron ${yaInsertados} de ${total} proveedores; el siguiente lote falló: ${getErrorMessage(error)}`,
  );
}

export async function insertProveedoresLote(
  proveedores: TablesInsert<"proveedores">[],
  onProgreso?: (insertados: number) => void,
): Promise<ResultadoImportLote<Proveedor>> {
  const { unicos, omitidos } = await prepararImportacion("proveedores", proveedores);
  const creados: Proveedor[] = [];
  const confirmarAltas = (altas: Proveedor[]): void => {
    creados.push(...altas);
    onProgreso?.(creados.length);
  };
  for (const lote of enTrozos(unicos, IMPORT_LOTE_TAMANO)) {
    await insertarLote(lote, creados.length, unicos.length, confirmarAltas);
  }
  return { creados, omitidos };
}
