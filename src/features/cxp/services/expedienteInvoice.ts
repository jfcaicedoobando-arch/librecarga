import { z } from "zod";
import { clienteConciliacion } from "@/services/conciliacion2027";

const costo = z.object({
  source: z.uuid(), currency: z.enum(["MXN", "USD", "EUR"]), review: z.boolean(),
  original: z.number().nullable(), covered: z.number().nullable(), remaining: z.number().nullable(),
});

export async function cobertura(id: string) {
  const { data, error } = await clienteConciliacion().rpc("invoice_control", { p_factura: id });
  if (error) throw new Error("No se pudo verificar el costo estimado.");
  return z.array(costo).parse(data);
}

export async function expediente(id: string, valores: Record<string, string> | null = null) {
  const { data, error } = await clienteConciliacion().rpc("invoice_documentar", {
    p_factura: id,
    p_datos: valores,
  });
  if (error) throw new Error(error.message);
  return z
    .record(z.string(), z.union([z.string(), z.number()]))
    .nullable()
    .parse(data);
}
