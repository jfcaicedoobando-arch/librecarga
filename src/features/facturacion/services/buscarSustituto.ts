import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { terminoRep } from "../domain/busquedaRep";

const coincidencia = z.object({
  pago_id: z.guid(), factura_id: z.guid(), factura_numero: z.string().trim().min(1),
  folio: z.string().trim().min(1), original: z.guid(), sustituto: z.guid(),
  fase: z.enum(["emitido", "cancelando", "rechazada"]),
});
const resultado = z.object({
  organization_id: z.guid(), termino: z.string(), coincidencias: z.array(coincidencia).max(5),
});

export async function buscarSustituto(organizacion: string, termino: string) {
  const scope = captureAuthOperationScope();
  const { data, error } = await supabase.functions.invoke<unknown>("facturapi-cancelar-rep", {
    body: { sustitucion: "buscar_sustituto", organization_id: organizacion, termino },
  });
  scope.assertCurrent();
  const r = resultado.safeParse(data);
  if (error || !r.success || r.data.organization_id !== organizacion || r.data.termino !== termino
    || r.data.coincidencias.some(c => c.original.toUpperCase() === c.sustituto.toUpperCase()
      || (c.sustituto.toUpperCase() !== termino && terminoRep(c.folio) !== termino))) {
    throw new Error("No se pudo verificar la búsqueda de sustitutos.");
  }
  return r.data.coincidencias;
}
