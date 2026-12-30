import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";

const estado = z.object({
  pago_id: z.guid(),
  original: z.guid(),
  sustituto: z.guid().nullish(),
  fase: z.enum(["emitiendo", "emitido", "cancelando", "rechazada"]),
  folio: z.string().nullable(),
}).refine(e => !e.sustituto || (e.fase !== "emitiendo" && e.sustituto.toUpperCase() !== e.original.toUpperCase()));

const respuesta = z.object({ organization_id: z.guid(), factura_id: z.guid(), estados: z.array(estado) });
export type EstadoRepAbierto = z.infer<typeof estado>;

/** Lectura por factura. La acción «consultar» también contacta al PAC y solo se ejecuta desde el diálogo. */
export async function leerEstadosRep(organizacion: string, factura: string) {
  const scope = captureAuthOperationScope();
  const { data, error } = await supabase.functions.invoke<unknown>("facturapi-cancelar-rep", {
    body: { sustitucion: "estados", organization_id: organizacion, factura_id: factura },
  });
  scope.assertCurrent();
  const r = respuesta.safeParse(data);
  if (error || !r.success || r.data.organization_id !== organizacion || r.data.factura_id !== factura) {
    throw new Error("No se pudo verificar el estado de las sustituciones de REP.");
  }
  return r.data.estados;
}
