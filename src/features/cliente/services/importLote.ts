import { supabase } from "@/integrations/supabase/client";
import type { Tables, TablesInsert } from "@/integrations/supabase/types";
import { IMPORT_LOTE_TAMANO } from "@/lib/csv/importLimits";
import { enTrozos, type ResultadoImportLote } from "@/lib/csv/dedupeImportLote";
import { getErrorMessage } from "@/lib/errors";
import { prepararImportacion } from "@/services/importarContrapartes";

type Cliente = Tables<"clientes">;

export async function createClientesLote(
  clientes: TablesInsert<"clientes">[],
  onProgreso?: (insertados: number) => void,
): Promise<ResultadoImportLote<Cliente>> {
  const { unicos, omitidos } = await prepararImportacion("clientes", clientes);
  const creados: Cliente[] = [];
  for (const lote of enTrozos(unicos, IMPORT_LOTE_TAMANO)) {
    const { data, error } = await supabase.rpc("crear_clientes", {
      p_clientes: lote,
    });
    if (error) {
      throw new Error(
        `Se importaron ${creados.length} de ${unicos.length} clientes; el siguiente lote falló: ${getErrorMessage(error)}`,
      );
    }
    creados.push(...(data ?? []));
    onProgreso?.(creados.length);
  }
  return { creados, omitidos };
}
