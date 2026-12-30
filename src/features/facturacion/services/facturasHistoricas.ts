import { z } from "zod";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { clienteConciliacion } from "@/services/conciliacion2027";

const fichas = z.array(z.object({
  id: z.guid(), factura: z.guid().nullable(), folio: z.string(), uuid: z.guid(),
  fecha: z.iso.date(), moneda: z.literal("USD"), subtotal: z.number(), iva: z.number(),
  total: z.number(), totalMigrado: z.number().nullable(), tc: z.number(),
  estado: z.enum(["ausente", "incompleta", "coincide"]),
}));

export async function consultarFacturasHistoricas(cliente: string) {
  const sesion = captureAuthDataScope();
  const { data, error } = await clienteConciliacion().rpc("ag19_consultar_facturas", { p_cliente: cliente });
  sesion.assertCurrent();
  if (error?.code === "PGRST202") return [];
  if (error) throw new Error("No se pudo consultar el expediente del ERP anterior.");
  return fichas.parse(data);
}
