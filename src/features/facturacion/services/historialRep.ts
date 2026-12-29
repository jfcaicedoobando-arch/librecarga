import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { descargarBlob } from "@/lib/downloadBlob";

const respuesta = z.object({
  pago: z.guid(), vigente: z.guid(),
  historial: z.object({
    original: z.guid(), cerrado: z.string(), acuseVerificado: z.boolean(), xml: z.string().max(2_000_000).optional(),
    fiscal: z.object({ fecha: z.string(), tipoCambio: z.number(), iva: z.number(), ivaMxn: z.number(), totalMxn: z.number() }).nullable(),
  }).nullable(),
});
export type RegistroRep = NonNullable<z.infer<typeof respuesta>["historial"]>;

export async function consultarHistorialRep(id: string, uuid: string, original?: string) {
  const scope = captureAuthOperationScope();
  const { data, error } = await supabase.functions.invoke<unknown>("facturapi-cancelar-rep", {
    body: { pago_id: id, uuid_actual: uuid.toUpperCase(), sustitucion: "historial", ...(original && { acuse: true }) },
  });
  scope.assertCurrent();
  const r = respuesta.safeParse(data);
  if (error || !r.success || r.data.pago !== id || r.data.vigente !== uuid.toUpperCase()) {
    throw new Error("No se pudo verificar el historial del REP vigente.");
  }
  const registro = r.data.historial;
  if (original) {
    if (!registro?.acuseVerificado || !registro.xml || registro.original !== original) {
      throw new Error("No se pudo verificar el acuse del comprobante original.");
    }
    descargarBlob(new Blob([registro.xml], { type: "application/xml" }), "Acuse_REP_" + original + ".xml");
  }
  return registro;
}
