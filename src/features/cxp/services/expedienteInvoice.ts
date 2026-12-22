import { z } from "zod";
import { clienteConciliacion } from "@/services/conciliacion2027";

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
